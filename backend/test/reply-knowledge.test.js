import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import mongoose from 'mongoose'
import request from 'supertest'
import app, { connectDatabase } from '../src/server.js'
import { noKnowledgeAnswer } from '../src/services/knowledgeSearch.js'

const key = () => randomBytes(16).toString('hex')

test('owner reply, CSRF recovery, private draft, publication and withdrawal', async t => {
  const uri = process.env.SHOPREPLY_TEST_MONGODB_URI
  assert.ok(uri, 'Set SHOPREPLY_TEST_MONGODB_URI to an isolated test instance')
  const dbName = 'sr_reply_' + key()
  await connectDatabase(uri, { dbName })
  t.after(async () => {
    if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  })
  const owner = request.agent(app)
  const token = async agent => (await agent.get('/api/auth/csrf').expect('Cache-Control', 'no-store').expect(200)).body.csrfToken
  async function register(agent) {
    const initial = await token(agent)
    await agent.post('/api/auth/register').set('X-CSRF-Token', initial)
      .send({ email: key() + '@test.invalid', password: key() }).expect(201)
    return token(agent)
  }
  const csrf = await register(owner)
  assert.equal(await token(owner), csrf, 'a second tab must not invalidate the first')
  const headers = { 'X-CSRF-Token': csrf }
  const widget = (await owner.get('/api/widget').expect(200)).body.widget.publicWidgetId
  await owner.put('/api/shop').set(headers).send({
    shopName: 'Demo Studio', faqs: [{ question: 'What are your hours?', answer: 'Open from 9 to 5.' }],
  }).expect(200)
  await owner.put('/api/widget').set(headers).send({ enabled: true, faqIndexes: [0], callbackRequestsEnabled: true }).expect(200)
  const api = '/api/public/widgets/' + widget
  const ask = async question => (await request(app).post(api + '/chat').send({ question }).expect(200)).body.answer
  const question = 'what services do u offer?'
  const text = 'We offer haircuts and styling. We also offer hair spa.'
  const visitorToken = key() + key()
  const handoff = await request(app).post(api + '/callback-requests').set('Idempotency-Key', key()).send({
    type: 'human_handoff', question, name: 'Test Visitor', phone: '+1 202 555 0144', consent: true, conversationToken: visitorToken,
  }).expect(201)
  const url = '/api/conversations/' + handoff.body.conversationId
  const messages = async () => (await owner.get(url).expect(200)).body.conversation.messages
  const sources = async () => (await owner.get('/api/knowledge-sources').expect(200)).body.sources
  const questionId = (await messages())[0].id
  const replyKey = key()
  const reply = (agent, token, id = questionId) => agent.post(url + '/messages')
    .set('X-CSRF-Token', token).set('Idempotency-Key', replyKey).send({ text, questionId: id })
  const other = request.agent(app)
  const otherToken = await register(other)
  await reply(other, otherToken).expect(404)
  await reply(owner, csrf, key()).expect(400)
  const rejected = await reply(owner, otherToken).expect(403)
  assert.equal(rejected.body.code, 'CSRF_INVALID')
  assert.equal((await messages()).length, 1)
  assert.deepEqual(await sources(), [])
  const sent = await reply(owner, await token(owner)).expect(200)
  const replay = await reply(owner, csrf).expect(200)
  assert.equal(replay.body.draftId, sent.body.draftId)
  assert.equal((await messages()).length, 2)
  const drafts = await sources()
  assert.equal(drafts.length, 1)
  const [draft] = drafts
  assert.equal(draft.id, sent.body.draftId)
  assert.equal(draft.title, question)
  assert.equal(draft.content, text)
  assert.equal(draft.published, false)
  assert.doesNotMatch(JSON.stringify(drafts), /Test Visitor|555 0144/)
  assert.equal(await ask(question), noKnowledgeAnswer)
  const source = '/api/knowledge-sources/' + draft.id
  const publish = (title, content) => owner.patch(source + '/publication').set(headers).send({ published: true, title, content })
  await other.patch(source + '/publication').set('X-CSRF-Token', otherToken).send({ published: true }).expect(404)
  await publish(question, text).expect(200)
  assert.equal(await ask('What services do you offer'), text)
  const edits = { title: 'What classes can I take?', content: 'Painting and pottery.' }
  await owner.patch(source).set(headers).send(edits).expect(200)
  await publish(question, text).expect(409)
  assert.equal(await ask(question), text)
  assert.equal(await ask(edits.title), noKnowledgeAnswer)
  await publish(edits.title, edits.content).expect(200)
  assert.equal(await ask(edits.title), edits.content)
  await owner.patch(source + '/publication').set(headers).send({ published: false }).expect(200)
  assert.equal(await ask(edits.title), noKnowledgeAnswer)
  await owner.post(url + '/messages').set(headers).set('Idempotency-Key', key()).send({ text: 'Private follow-up.' }).expect(200)
  assert.equal((await sources()).length, 1)
})
