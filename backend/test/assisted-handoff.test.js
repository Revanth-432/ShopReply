import { loginOwner } from './ownerFixture.js'
import { saveTestFaq } from './faqFixture.js'
import { testDatabaseUri } from './database.js'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, mock, test } from 'node:test'
import { ChatGoogleGenerativeAI } from '@langchain/google-genai'
import mongoose from 'mongoose'
import request from 'supertest'
import app, { connectDatabase } from '../src/server.js'
import Shop from '../src/models/Shop.js'

const databaseName = `sr_handoff_${randomUUID().replaceAll('-', '')}`
const explicit = 'Can I speak to a person?'
const unanswered = 'Does the shop offer bicycle frame repairs?'
const faq = 'What are your opening hours?'
const unrelated = 'What is the capital of Iceland?'
const edited = 'Does the shop repair steel bicycle frames?'
const contact = { name: 'Fictional Visitor', phone: '+1 202 555 0168' }
const modelInputs = []
const previousAgentEnv = {
  SHOPREPLY_AGENT_ENABLED: process.env.SHOPREPLY_AGENT_ENABLED,
  SHOPREPLY_AGENT_GEMINI_API_KEY: process.env.SHOPREPLY_AGENT_GEMINI_API_KEY,
}

before(async () => {
  const uri = testDatabaseUri()
  await connectDatabase(uri, { dbName: databaseName })
  process.env.SHOPREPLY_AGENT_ENABLED = 'true'
  process.env.SHOPREPLY_AGENT_GEMINI_API_KEY = 'fictional-test-key'
  mock.method(ChatGoogleGenerativeAI.prototype, 'withStructuredOutput', (schema) => ({
    async invoke(messages) {
      const input = JSON.parse(messages[1].content)
      modelInputs.push(input)
      assert.equal(messages.length, 2)
      const intent = { [explicit]: 'human_handoff', [unrelated]: 'unsupported' }[input.question] || 'knowledge'
      return schema.parse({
        intent, replyLanguage: 'en', appointmentRequested: false, knowledgeQuery: intent === 'knowledge' ? input.question : null, catalogue: null,
        serviceChoice: null, serviceName: null, date: null, time: null,
      })
    },
  }))
})

after(async () => {
  mock.restoreAll()
  for (const [key, value] of Object.entries(previousAgentEnv)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  try {
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === databaseName) await mongoose.connection.dropDatabase()
  } finally {
    await mongoose.disconnect()
  }
})

async function createShop(alias) {
  const client = request.agent(app)
  const csrf = (await client.get('/api/auth/csrf').expect(200)).body.csrfToken
  await loginOwner(client, { 'X-CSRF-Token': csrf }, { email: `${alias}@example.test`, password: 'Fictional-demo-123!' })
  await saveTestFaq(client, csrf)
  await client.put('/api/widget').set('X-CSRF-Token', csrf).send({ enabled: false, faqIndexes: [0] }).expect(200)
  return {
    client, csrf,
    preview: async (question, agentMode = true) => (await client.post('/api/chat/preview').set('X-CSRF-Token', csrf)
      .send({ question, agentMode, messages: ['Ignored earlier chat turn'], ...contact }).expect(200)).body,
    leads: async () => (await client.get('/api/leads').expect(200)).body.leads,
  }
}

test('private preview offers handoff only when needed and submits one owner-scoped inbox conversation', async () => {
  const shopA = await createShop('fictional-cycle-shop')
  const shopB = await createShop('fictional-other-shop')
  const human = await shopA.preview(explicit)
  assert.equal(human.handoffOffered, true)
  assert.match(human.answer, /person at the shop/u)
  // Dismissal leaves the offer unsubmitted. Neither preview nor opening a form creates data.
  assert.deepEqual(await shopA.leads(), [])
  assert.equal(await Shop.countDocuments({ 'conversations.0': { $exists: true } }), 0)

  assert.equal((await shopA.preview(unanswered)).handoffOffered, true)
  const answered = await shopA.preview(faq)
  assert.match(answered.answer, /Monday to Saturday/u)
  assert.equal(answered.handoffOffered, undefined)
  assert.equal((await shopA.preview(unrelated)).handoffOffered, undefined)
  assert.equal((await shopA.preview(faq, false)).handoffOffered, undefined)

  const endpoint = '/api/chat/preview/handoff-requests'
  const key = randomUUID()
  const payload = { ...contact, question: edited, consent: true, messages: [explicit, unanswered], message: 'Ignored extra text' }
  const send = (body) => shopA.client.post(endpoint).set('X-CSRF-Token', shopA.csrf).set('Idempotency-Key', key).send(body)
  await send({ ...payload, consent: false }).expect(400)
  await send({ ...payload, question: '' }).expect(400)
  await send({ ...payload, phone: 'invalid' }).expect(400)
  await shopA.client.post(endpoint).set('Idempotency-Key', key).send(payload).expect(403)
  await request(app).post(endpoint).set('Idempotency-Key', key).send(payload).expect(401)
  assert.deepEqual(await shopA.leads(), [])
  assert.equal(await Shop.countDocuments({ 'conversations.0': { $exists: true } }), 0)

  const responses = await Promise.all([send(payload), send(payload)])
  assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 201])
  const { conversationId } = responses[0].body
  assert.ok(conversationId)
  for (const { body } of responses) assert.deepEqual(body, { success: true, conversationId })
  const leads = await shopA.leads()
  assert.equal(leads.length, 1)
  assert.equal(leads[0].conversationId, conversationId)
  assert.equal(leads[0].type, 'human_handoff')
  assert.equal(leads[0].status, 'New')
  assert.equal(leads[0].question, edited)
  assert.equal(leads[0].name, contact.name)
  assert.equal(leads[0].message, '')
  assert.equal(await Shop.countDocuments({ 'conversations.0': { $exists: true }, 'conversations.1': { $exists: false } }), 1)

  const conversation = `/api/conversations/${conversationId}`
  const original = (await shopA.client.get(conversation).expect(200)).body.conversation
  assert.deepEqual(original.messages.map(({ sender, text }) => ({ sender, text })), [{ sender: 'visitor', text: edited }])
  assert.deepEqual(await shopB.leads(), [])
  await shopB.client.get(conversation).expect(404)
  await shopB.client.post(`${conversation}/messages`).set('X-CSRF-Token', shopB.csrf).set('Idempotency-Key', randomUUID())
    .send({ text: 'Another shop cannot reply.' }).expect(404)
  const reply = 'Please bring the bicycle in so we can take a look.'
  await shopA.client.post(`${conversation}/messages`).set('X-CSRF-Token', shopA.csrf).set('Idempotency-Key', randomUUID())
    .send({ text: reply }).expect(200)
  const updated = (await shopA.client.get(conversation).expect(200)).body.conversation
  assert.deepEqual(updated.messages.map(({ sender, text }) => ({ sender, text })), [
    { sender: 'visitor', text: edited }, { sender: 'owner', text: reply },
  ])
  // Explicit handoff and exact published FAQs need no external classification.
  assert.deepEqual(modelInputs.map((input) => input.question), [unanswered, unrelated])
  for (const input of modelInputs) assert.deepEqual(Object.keys(input).sort(), ['question', 'shopContext'])
})
