import { loginOwner } from './ownerFixture.js'
import { saveTestFaq } from './faqFixture.js'
import { testDatabaseUri } from './database.js'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { after, test } from 'node:test'
import mongoose from 'mongoose'
import request from 'supertest'
import app, { connectDatabase } from '../src/server.js'
import Shop from '../src/models/Shop.js'

const mailbox = new Map()
let attempts = 0
let loseResponse = false
app.locals.mailTransport = async mail => {
  attempts++
  if (mailbox.has(mail.key)) assert.deepEqual(mailbox.get(mail.key), mail)
  mailbox.set(mail.key, mail)
  if (loseResponse) throw Error()
}
process.env.SHOPREPLY_EMAIL_SECRET = randomBytes(32).toString('hex')
process.env.SHOPREPLY_PUBLIC_URL = 'http://localhost:5173'
after(() => mongoose.disconnect())

async function owner() {
  const agent = request.agent(app)
  const csrf = (await agent.get('/api/auth/csrf')).body.csrfToken
  const headers = { 'X-CSRF-Token': csrf }
  await loginOwner(agent, headers, { email: randomUUID()+'@example.test', password: randomUUID() })
  await agent.get('/api/shop').expect(200)
  await saveTestFaq(agent, csrf)
  const widget = await agent.put('/api/widget').set(headers).send({ enabled:true, faqIndexes:[0], callbackRequestsEnabled:true }).expect(200)
  return { widget: widget.body.widget.publicWidgetId, post: path => agent.post(path).set(headers) }
}

test('verified conversation mail, independent retry and isolation', async () => {
  const uri = testDatabaseUri()
  await connectDatabase(uri, { dbName: 'email_' + randomBytes(12).toString('hex') })
  const a = await owner(), b = await owner()
  const base = '/api/public/widgets/' + a.widget
  const question = 'Are group tours possible?'
  const token = randomBytes(32).toString('hex')
  const handoff = (emailConsent, key = randomUUID()) => request(app).post(base + '/callback-requests').set('Idempotency-Key', key)
    .send({ name:'Test', phone:'5550100100', question, consent:true, type:'human_handoff', conversationToken:token, email:'visitor@example.test', emailConsent })
  const send = (id, text, key = randomUUID()) => a.post('/api/conversations/'+id+'/messages').set('Idempotency-Key',key).send({ text }).expect(200)
  const off = (await handoff(false).expect(201)).body.conversationId
  await send(off,'No email')
  assert.equal(attempts,0)
  const key = randomUUID()
  const id = (await handoff(true,key).expect(201)).body.conversationId
  await handoff(true,key).expect(200)
  await send(id,'Earlier reply')
  assert.equal(attempts,1)
  const invitation = mailbox.get('verify-'+id)
  assert.ok(!invitation.text.includes(question) && !invitation.text.includes('/conversation#'))
  const path = base+'/conversations/'+id
  const header = 'X-Conversation-Token'
  const proof = invitation.text.split('.').at(-1)
  await request(app).get(path).set(header,proof).expect(404)
  const verify = code => request(app).post(path+'/verify-email').set(header,code)
  await verify('0'.repeat(64)).expect(404)
  await verify(proof).expect(204)
  await verify(proof).expect(404)
  const text = 'Yes, groups of up to ten.\nWelcome!'
  const replyKey = randomUUID()
  const result = await send(id,text,replyKey)
  await send(id,text,replyKey)
  assert.equal(attempts,2)
  assert.equal(result.body.conversation.messages.at(-1).emailStatus,'sent')
  const mail = [...mailbox.values()][1]
  assert.equal(mail.to,'visitor@example.test')
  assert.ok(mail.text.includes('\n\n'+text+'\n\n') && !mail.text.includes(question) && !mail.text.includes('Earlier reply'))
  const access = mail.text.match(/\.([a-f0-9]{64})\n/)[1]
  const saved = JSON.stringify(await Shop.findOne({publicWidgetId:a.widget}).lean())
  for (const value of [access,proof,token]) assert.ok(!saved.includes(value))
  await request(app).get(path.replace(a.widget,b.widget)).set(header,access).expect(404)
  await request(app).get(path.replace(id,off)).set(header,access).expect(404)
  const view = await request(app).get(path).set(header,access).expect(200)
  assert.equal(view.body.messages.length,3)
  assert.ok(!view.text.includes('visitor@example.test'))
  await request(app).post(path+'/messages').set(header,access).set('Idempotency-Key',randomUUID()).send({text:'Thanks'}).expect(200)
  await request(app).get(path).set(header,token).expect(200)
  assert.equal(attempts,2)
  loseResponse = true
  const failed = (await send(id,'Second reply')).body.conversation.messages.at(-1)
  assert.equal(failed.emailStatus,'failed')
  loseResponse = false
  const retry = '/api/conversations/'+id+'/messages/'+failed.id+'/retry-email'
  await b.post(retry).expect(404)
  await request(app).post(retry).expect(401)
  await Promise.all([a.post(retry).expect(200),a.post(retry).expect(200)])
  const retried = await a.post(retry).expect(200)
  assert.equal(retried.body.conversation.messages.length,5)
  assert.equal(retried.body.conversation.messages.at(-1).emailStatus,'sent')
  assert.equal(attempts,4)
  assert.equal(mailbox.size,3)
  const transport = app.locals.mailTransport
  app.locals.mailTransport = async () => { throw Error() }
  const rejected = (await send(id,'Still in the inbox')).body.conversation.messages.at(-1)
  assert.equal(rejected.emailStatus,'failed')
  assert.equal(mailbox.size,3)
  app.locals.mailTransport = transport
  const recover = retry.replace(failed.id,rejected.id)
  await a.post(recover).expect(200)
  await a.post(recover).expect(200)
  assert.equal(mailbox.size,4)
  assert.ok(mailbox.get('reply-'+rejected.id).text.includes('Still in the inbox'))
  const expired = (await handoff(true).expect(201)).body.conversationId
  await Shop.updateOne({'conversations._id':expired},{$set:{'conversations.$.verificationExpiresAt':new Date(0)}})
  await request(app).post(path.replace(id,expired)+'/verify-email').set(header,mailbox.get('verify-'+expired).text.split('.').at(-1)).expect(404)
})

test('missing settings are detected before opt-in, failed delivery recovers on the same thread', async () => {
  const a = await owner()
  const base = '/api/public/widgets/' + a.widget
  const token = randomBytes(32).toString('hex')
  const ask = () => request(app).post(base + '/callback-requests').set('Idempotency-Key', randomUUID())
    .send({ name:'Test', phone:'5550100100', question:'How long is the workshop?', consent:true, type:'human_handoff',
      conversationToken:token, email:'test@example.test', emailConsent:true })
  const transport = app.locals.mailTransport
  const secret = process.env.SHOPREPLY_EMAIL_SECRET
  delete process.env.SHOPREPLY_EMAIL_SECRET
  const info = await request(app).get(base).expect(200)
  assert.equal(info.body.replyEmailEnabled, false)
  assert.ok(!info.text.includes('SHOPREPLY'))
  await ask().expect(503)
  process.env.SHOPREPLY_EMAIL_SECRET = secret
  assert.equal((await request(app).get(base)).body.replyEmailEnabled, true)
  app.locals.mailTransport = async () => { throw Error() }
  const created = (await ask().expect(201)).body
  assert.equal(created.emailVerification, 'failed')
  app.locals.mailTransport = transport
  const id = created.conversationId
  const path = base + '/conversations/' + id
  const header = 'X-Conversation-Token'
  const retry = (value = token) => request(app).post(path + '/resend-verification').set(header, value).send({ email: 'other@example.test' })
  const ready = () => Shop.updateOne({ 'conversations._id':id }, { $set:{ 'conversations.$.verificationAttemptAt':new Date(Date.now()-61000) } })
  const before = attempts
  await retry('a'.repeat(64)).expect(404)
  assert.ok((await retry().expect(200)).body.verification.retryAfter > 0)
  assert.equal(attempts, before)
  await ready()
  const results = await Promise.all([retry().expect(200), retry().expect(200)])
  assert.equal(results.filter(result => result.body.verification.attempted).length, 1)
  assert.equal(attempts, before + 1)
  const first = mailbox.get('verify-' + id + '-1')
  assert.equal(first.to, 'test@example.test')
  const proof = first.text.split('.').at(-1)
  const verify = code => request(app).post(path+'/verify-email').set(header,code)
  await ready()
  await retry().expect(200)
  await verify(proof).expect(404)
  const second = mailbox.get('verify-' + id + '-2')
  await ready()
  app.locals.mailTransport = async () => { throw Error() }
  assert.equal((await retry().expect(200)).body.verification.state, 'failed')
  app.locals.mailTransport = transport
  await ready()
  assert.equal((await retry().expect(200)).body.verification.remaining, 0)
  await verify(second.text.split('.').at(-1)).expect(204)
  assert.equal((await retry().expect(200)).body.verification.state, 'verified')
  const thread = await request(app).get(path).set(header,token).expect(200)
  assert.equal(thread.body.verification.state, 'verified')
  assert.ok(!thread.text.includes('test@example.test'))
  assert.equal(attempts, before+2)
  const saved = await Shop.findOne({publicWidgetId:a.widget}).lean()
  assert.equal(saved.leads.length, 1)
  assert.equal(saved.conversations.length, 1)
})
