import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'
import { test } from 'node:test'
import mongoose from 'mongoose'
import request from 'supertest'
import app, { connectDatabase } from '../src/server.js'
import Shop from '../src/models/Shop.js'
import { owner, route } from './notificationFixture.js'

const token = () => randomBytes(32).toString('hex')

test('only verified shops get one generic alert on new handoffs, including concurrent retries', async t => {
  const dbName = 'sr_alerts_' + randomUUID().replaceAll('-', '')
  assert.ok(process.env.SHOPREPLY_TEST_MONGODB_URI)
  await connectDatabase(process.env.SHOPREPLY_TEST_MONGODB_URI, { dbName })
  const inbox = []
  let reject = false
  let attempts = 0
  process.env.SHOPREPLY_PUBLIC_URL = 'http://127.0.0.1:5173'
  process.env.SHOPREPLY_EMAIL_SECRET = token()
  app.locals.mailTransport = async mail => {
    attempts++
    if (reject) throw Error()
    inbox.push(mail)
  }
  t.after(async () => {
    delete app.locals.mailTransport
    try {
      if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase()
    } finally { await mongoose.disconnect() }
  })
  const a = await owner(), b = await owner()
  const settings = route + '/email'
  const state = (shop, value) => shop.client.get(settings).expect(200, { state: value })
  const start = shop => shop.client.post(settings+'/code').set(shop.headers)
    .send({ email: 'override@example.test', shopId: b.shopId })
  const verify = (shop, code) => shop.client.post(settings+'/verify').set(shop.headers).send({ code, shopId: a.shopId })
  const code = () => inbox.at(-1).text.match(/\b\d{8}\b/)[0]
  function handoff(shop) {
    const key = randomUUID()
    const fields = { type: 'human_handoff', question: 'Secret question?', conversationToken: token() }
    return () => shop.submit('callback-requests', key, fields)
  }
  await request(app).get(settings).expect(401)
  await a.client.post(settings+'/code').expect(403)
  await a.client.delete(settings).expect(403)
  await state(a,'off')
  await handoff(a)().expect(201)
  assert.equal(attempts,0)
  await start(a).expect(200)
  const first = code()
  assert.equal(inbox[0].to,a.email)
  assert.ok(!JSON.stringify((await Shop.findById(a.shopId).lean()).ownerAlert).includes(first))
  await state(a,'pending')
  await handoff(a)().expect(201)
  assert.equal(attempts,1)
  await verify(b,first).expect(400)
  await state(b,'off')
  await Shop.updateOne({ _id: a.shopId }, { $set: { 'ownerAlert.expiresAt': new Date(0) } })
  await verify(a,first).expect(400)
  await start(a).expect(200)
  const active = code()
  await verify(a,active).expect(200)
  await verify(a,active).expect(400)
  await a.signInAgain()
  await state(a,'enabled')
  const submit = handoff(a)
  const replies = await Promise.all([submit(),submit()])
  assert.deepEqual(replies.map(r=>r.status).sort(),[200,201])
  assert.equal(attempts,3)
  const alert = inbox.at(-1)
  assert.equal(alert.to,a.email)
  assert.equal(alert.key, 'owner-handoff-'+replies[0].body.conversationId)
  assert.equal(alert.text.split('\n').at(-1),'http://127.0.0.1:5173/')
  assert.doesNotMatch(alert.subject+alert.text,/Private|Secret|2025550199|example\.test|[a-f0-9]{24}/)
  await a.submit('callback-requests', randomUUID(), {}).expect(201)
  await a.submit('appointment-requests', randomUUID(), {
    date: new Date(Date.now()+86400000*3).toISOString().slice(0,10), time:'12:00', service:'Sample',
  }).expect(201)
  await handoff(b)().expect(201)
  assert.equal(attempts,3)
  await start(b).expect(200)
  await verify(b,code()).expect(200)
  await handoff(b)().expect(201)
  assert.equal(inbox.at(-1).to,b.email)
  assert.equal(attempts,5)
  reject = true
  const failed = handoff(a)
  const { body } = await failed().expect(201)
  await failed().expect(200)
  assert.equal(attempts,6)
  const path = '/api/conversations/' + body.conversationId
  await b.client.get(path).expect(404)
  await a.client.get(path).expect(200)
  assert.equal((await a.list()).notifications[0].id,body.conversationId)
  await a.client.delete(settings).set(a.headers).expect(200)
  await state(a,'off')
  await state(b,'enabled')
  await handoff(a)().expect(201)
  assert.equal(attempts,6)
  await start(a).expect(503)
  await state(a,'off')
})
