import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import request from 'supertest'
import Shop from '../src/models/Shop.js'
import { app, details, secret, setup } from './appointmentFixture.js'

test('appointment email is request-specific, uses the receipt and retries independently', async t => {
  const base = 'http://127.0.0.1:5173'
  process.env.SHOPREPLY_PUBLIC_URL = base
  process.env.SHOPREPLY_EMAIL_SECRET = secret()
  const inbox = new Map()
  let failure = ''
  let calls = 0
  app.locals.mailTransport = async mail => {
    calls++
    if (failure === 'reject') throw Error()
    if (inbox.has(mail.key)) assert.deepEqual(mail, inbox.get(mail.key))
    inbox.set(mail.key, mail)
    if (failure === 'lost-response') throw Error()
  }
  t.after(() => { delete app.locals.mailTransport })
  const a = await setup('Demo workshops', true)
  const b = await setup('Demo consultations', false)
  const opt = { emailConsent: true, email: 'visitor@example.test' }
  const verify = (widget, id, token) => request(app)
    .post('/api/public/widgets/'+widget+'/appointment-requests/'+id+'/verify-email').send({ token })
  async function submit(shop) {
    const seed = secret(), key = randomUUID()
    const result = await shop.submit(seed, key, opt).expect(201)
    assert.equal(result.body.emailVerification, 'pending')
    const token = result.body.statusToken
    const repeated = await shop.submit(seed, key, opt).expect(200)
    assert.equal(repeated.body.statusToken, token)
    await shop.submit(undefined, key).expect(200, { success: true })
    await shop.verify(token, 'Pending')
    const invite = [...inbox.values()].at(-1)
    assert.equal(invite.to, opt.email)
    assert.ok(!invite.text.includes('/appointment-status') && !invite.text.includes(details.name))
    const [widget, id, proof] = invite.text.split('#')[1].split('.')
    assert.equal(widget, shop.widgetId)
    const stored = JSON.stringify(await Shop.findOne({publicWidgetId:widget}).lean())
    for (const value of [seed, proof, token]) assert.ok(!stored.includes(value))
    return { widget, id, proof, token, url: base+'/appointment-status#'+widget+'.'+token }
  }
  await a.submit(secret(),randomUUID(),{...opt,email:'invalid'}).expect(400)
  const first = await submit(a)
  const other = await submit(b)
  assert.equal(calls, 2)
  await verify(other.widget, first.id, first.proof).expect(404)
  await verify(first.widget, first.id, other.proof).expect(404)
  await verify(first.widget, first.id, first.proof).expect(204)
  await verify(first.widget, first.id, first.proof).expect(404)
  await b.decide(first.id, 'Confirmed').expect(409)
  assert.equal(calls, 2)
  const decisions = await Promise.all([a.decide(first.id,'Confirmed'),a.decide(first.id,'Confirmed')])
  assert.deepEqual(decisions.map(r=>r.status).sort(), [200,409])
  await a.verify(first.token,'Confirmed',true)
  const booked = inbox.get('appointment-'+first.id+'-Confirmed')
  assert.match(booked.text,/your slot is reserved/)
  assert.ok(booked.text.endsWith(first.url))
  assert.ok(!booked.text.includes(details.phone))
  await b.decide(other.id,'Confirmed').expect(200)
  assert.equal(calls,3)
  await verify(other.widget,other.id,other.proof).expect(204)
  const accepted = inbox.get('appointment-'+other.id+'-Confirmed')
  assert.match(accepted.text,/No slot was reserved/)
  assert.ok(accepted.text.endsWith(other.url))
  await b.verify(other.token,'Confirmed')
  const declined = await submit(b)
  await verify(other.widget,declined.id,other.proof).expect(404)
  await verify(other.widget,declined.id,declined.proof).expect(204)
  failure = 'lost-response'
  const failed = await b.decide(declined.id, 'Declined').expect(200)
  assert.equal(failed.body.request.emailStatus,'failed')
  await b.verify(declined.token,'Declined')
  await a.retry(declined.id).expect(404)
  await b.decide(declined.id,'Declined').expect(409)
  failure = ''
  await Promise.all([b.retry(declined.id).expect(200), b.retry(declined.id).expect(200)])
  assert.equal((await b.retry(declined.id)).body.request.emailStatus,'sent')
  assert.equal(calls,7)
  assert.equal(inbox.size,6)
  assert.match(inbox.get('appointment-'+declined.id+'-Declined').text,/declined/)
  const optOut = secret()
  await b.submit(optOut,randomUUID(),{email:opt.email,emailConsent:false}).expect(201,{success:true})
  const plain = (await b.list()).find(r=>r.status==='Pending')
  await b.decide(plain.id,'Confirmed').expect(200)
  assert.equal(calls,7)
  const expired = await submit(b)
  await Shop.updateOne({'appointmentRequests._id':expired.id},{$set:{'appointmentRequests.$.verificationExpiresAt':new Date(0)}})
  await verify(expired.widget,expired.id,expired.proof).expect(404)
  await b.decide(expired.id,'Declined').expect(200)
  assert.equal(calls,8)
  const rejected = await submit(b)
  await verify(rejected.widget,rejected.id,rejected.proof).expect(204)
  failure = 'reject'
  await b.decide(rejected.id,'Confirmed').expect(200)
  await b.verify(rejected.token,'Confirmed')
  failure = ''
  await b.retry(rejected.id).expect(200)
  assert.equal(inbox.size,9)
})
