import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { after, before, mock, test } from 'node:test'
import { ChatGoogleGenerativeAI } from '@langchain/google-genai'
import mongoose from 'mongoose'
import request from 'supertest'
import Shop from '../src/models/Shop.js'
import app, { connectDatabase } from '../src/server.js'

const databaseName = `sr_summary_${randomUUID().replaceAll('-', '')}`
const customerName = 'Fictional Visitor'
const phone = '+1 202 555 0168'
const email = 'fictional-visitor@example.test'
const question = `Can you do a group haircut? Reference FAMILY. I’m ${customerName}, ${phone}, ${email}.`
const privateNote = 'A fictional lead note that must stay out of the model request.'
const excludedMessage = 'An earlier shop message outside the summary excerpt.'
const sizeQuestion = 'How many people are coming?'
const modelInputs = []
let mode = 'valid'
const previousKey = process.env.SHOPREPLY_AGENT_GEMINI_API_KEY

before(async () => {
  const uri = process.env.SHOPREPLY_TEST_MONGODB_URI || process.env.MONGODB_URI
  assert.ok(uri, 'Set SHOPREPLY_TEST_MONGODB_URI or configure MONGODB_URI for the isolated conversation summary test')
  await connectDatabase(uri, { dbName: databaseName })
  process.env.SHOPREPLY_AGENT_GEMINI_API_KEY = 'fictional-test-key'
  mock.method(ChatGoogleGenerativeAI.prototype, 'withStructuredOutput', (schema) => ({
    async invoke(messages) {
      const reviewed = JSON.parse(messages[1].content)
      modelInputs.push(reviewed)
      if (mode === 'unavailable') throw new Error('Fictional provider failure detail')
      if (mode === 'invalid') return schema.parse({ customerRequest: [1], shopResponse: [0], stillOpen: [3] })
      return schema.parse({ customerRequest: [0], shopResponse: [1], stillOpen: [1] })
    },
  }))
})

after(async () => {
  mock.restoreAll()
  if (previousKey === undefined) delete process.env.SHOPREPLY_AGENT_GEMINI_API_KEY
  else process.env.SHOPREPLY_AGENT_GEMINI_API_KEY = previousKey
  try {
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === databaseName) await mongoose.connection.dropDatabase()
  } finally {
    await mongoose.disconnect()
  }
})

async function owner(alias) {
  const client = request.agent(app)
  const csrf = (await client.get('/api/auth/csrf').expect(200)).body.csrfToken
  await client.post('/api/auth/register').set('X-CSRF-Token', csrf)
    .send({ email: `${alias}@example.test`, password: 'Fictional-demo-123!' }).expect(201)
  const settings = await client.put('/api/widget').set('X-CSRF-Token', csrf)
    .send({ enabled: true, faqIndexes: [0], callbackRequestsEnabled: true }).expect(200)
  return { client, csrf, widgetId: settings.body.widget.publicWidgetId }
}

test('one approved redacted excerpt produces an owner-only summary without changing or sending messages', async () => {
  const a = await owner('fictional-hair-shop')
  const b = await owner('fictional-other-shop')
  const token = randomBytes(32).toString('hex')
  const widget = `/api/public/widgets/${a.widgetId}`
  const handoff = await request(app).post(`${widget}/callback-requests`).set('Idempotency-Key', randomUUID())
    .send({ type: 'human_handoff', question, name: customerName, phone, message: privateNote, consent: true, conversationToken: token }).expect(201)
  const visitor = `${widget}/conversations/${handoff.body.conversationId}`
  const conversation = `/api/conversations/${handoff.body.conversationId}`
  const viewExcerpt = `${conversation}/summary-excerpt`
  const summaryEndpoint = `${conversation}/summary`
  const submitSummary = (payload, actor = a) => actor.client.post(summaryEndpoint).set('X-CSRF-Token', actor.csrf).send(payload)
  const ownerReply = (text) => a.client.post(`${conversation}/messages`).set('X-CSRF-Token', a.csrf).set('Idempotency-Key', randomUUID()).send({ text }).expect(200)
  await ownerReply(excludedMessage)
  await request(app).post(`${visitor}/messages`).set('X-Conversation-Token', token).set('Idempotency-Key', randomUUID())
    .send({ text: 'We are checking our options.' }).expect(200)
  await ownerReply('Thanks for checking with us.')
  await ownerReply(sizeQuestion)

  const beforeShop = await Shop.findOne({ publicWidgetId: a.widgetId }).lean()
  const beforeVisitor = (await request(app).get(visitor).set('X-Conversation-Token', token).expect(200)).body
  assert.equal(beforeVisitor.messages.length, 5)
  const preview = await a.client.get(viewExcerpt).expect(200)
  assert.equal(preview.headers['cache-control'], 'no-store')
  const { excerpt } = preview.body
  assert.equal(excerpt.length, 4)
  assert.match(excerpt[0].text, /group haircut/u)
  for (const hidden of [customerName, phone, email, privateNote, excludedMessage]) assert.ok(!JSON.stringify(excerpt).includes(hidden))

  const reviewed = [excerpt[0], excerpt.at(-1)].map(({ id, text }) => ({ id, text: text.replace('FAMILY', '[redacted]') }))
  const body = { approved: true, messages: reviewed }
  await request(app).get(viewExcerpt).expect(401)
  await request(app).post(summaryEndpoint).send(body).expect(401)
  await b.client.get(viewExcerpt).expect(404)
  await submitSummary(body, b).expect(404)
  await a.client.post(summaryEndpoint).send(body).expect(403)
  await submitSummary({ ...body, approved: false }).expect(400)
  await submitSummary({ ...body, messages: [{ ...reviewed[0], text: 'x'.repeat(241) }] }).expect(400)
  await submitSummary({ ...body, messages: [reviewed[0], { ...reviewed[1], text: privateNote }] }).expect(400)
  assert.deepEqual(modelInputs, [])

  const response = await submitSummary(body).expect(200)
  assert.equal(response.headers['cache-control'], 'no-store')
  assert.deepEqual(modelInputs[0], [
    { index: 0, speaker: 'customer', text: reviewed[0].text }, { index: 1, speaker: 'shop', text: sizeQuestion },
  ])
  assert.deepEqual(response.body.summary, {
    customerRequest: [reviewed[0].text], shopResponse: [sizeQuestion], stillOpen: [sizeQuestion],
  })
  assert.doesNotMatch(JSON.stringify(response.body), /confirmed|promise|FAMILY/u)

  mode = 'invalid'
  const invalid = await submitSummary(body).expect(503)
  assert.equal(invalid.body.summary, undefined)
  assert.match(invalid.body.error, /Could not generate a verified summary/u)
  mode = 'unavailable'
  const unavailable = await submitSummary(body).expect(503)
  assert.equal(unavailable.body.summary, undefined)
  assert.doesNotMatch(JSON.stringify(unavailable.body), /Fictional provider failure detail/u)

  await request(app).post(`${visitor}/summary`).set('X-Conversation-Token', token).send(body).expect(404)
  const afterVisitor = (await request(app).get(visitor).set('X-Conversation-Token', token).expect(200)).body
  assert.deepEqual(afterVisitor, beforeVisitor)
  assert.deepEqual(await Shop.findOne({ publicWidgetId: a.widgetId }).lean(), beforeShop)
  const ownerConversation = (await a.client.get(conversation).expect(200)).body.conversation
  assert.deepEqual(ownerConversation.messages, beforeVisitor.messages)
  assert.equal(ownerConversation.summary, undefined)
})
