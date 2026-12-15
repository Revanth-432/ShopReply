import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, mock, test } from 'node:test'
import { ChatGoogleGenerativeAI } from '@langchain/google-genai'
import mongoose from 'mongoose'
import request from 'supertest'
import app, { connectDatabase } from '../src/server.js'
import Shop from '../src/models/Shop.js'

const databaseName = `sr_assisted_${randomUUID().replaceAll('-', '')}`
const futureDate = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10)
const contact = { name: 'Fictional Visitor', phone: '+1 202 555 0147' }
const timezone = 'Asia/Kolkata'
const modelInputs = []
const previousAgentEnv = {
  SHOPREPLY_AGENT_ENABLED: process.env.SHOPREPLY_AGENT_ENABLED,
  SHOPREPLY_AGENT_GEMINI_API_KEY: process.env.SHOPREPLY_AGENT_GEMINI_API_KEY,
}

before(async () => {
  const uri = process.env.SHOPREPLY_TEST_MONGODB_URI || process.env.MONGODB_URI
  assert.ok(uri, 'Set SHOPREPLY_TEST_MONGODB_URI or configure MONGODB_URI for the isolated test')
  await connectDatabase(uri, { dbName: databaseName })
  process.env.SHOPREPLY_AGENT_ENABLED = 'true'
  process.env.SHOPREPLY_AGENT_GEMINI_API_KEY = 'fictional-test-key'
  mock.method(ChatGoogleGenerativeAI.prototype, 'withStructuredOutput', (schema) => ({
    async invoke(messages) {
      const { question } = JSON.parse(messages[1].content)
      modelInputs.push(JSON.stringify(messages))
      return schema.parse({
        intent: 'availability', replyLanguage: 'en', appointmentRequested: question.startsWith('Book'), knowledgeQuery: null, catalogue: null,
        serviceChoice: 'matched', serviceName: 'Haircut', date: futureDate,
        time: question.includes('11:30') ? '11:30' : '10:30',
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

async function createShop(alias, service) {
  const client = request.agent(app)
  const csrf = (await client.get('/api/auth/csrf').expect(200)).body.csrfToken
  await client.post('/api/auth/register').set('X-CSRF-Token', csrf)
    .send({ email: `${alias}@example.test`, password: 'Fictional-demo-123!' }).expect(201)
  const weeklyWorkingHours = Array.from({ length: 7 }, (_, dayOfWeek) => ({
    dayOfWeek, enabled: true, startTime: '10:00', endTime: '14:00',
  }))
  await client.put('/api/widget').set('X-CSRF-Token', csrf).send({
    enabled: false, faqIndexes: [], appointmentRequestsEnabled: true, availabilityEnabled: true,
    availabilityStaffName: 'Fictional Staff', availabilityServiceName: service, timezone, weeklyWorkingHours,
  }).expect(200)
  return {
    client,
    preview: (question) => client.post('/api/chat/preview').set('X-CSRF-Token', csrf).send({ question, agentMode: true }).expect(200),
    submit: (offer, consent = true, key = randomUUID()) => client.post('/api/appointment-requests')
      .set('X-CSRF-Token', csrf).set('Idempotency-Key', key).send({ ...offer, ...contact, consent }),
    confirm: (id) => client.patch(`/api/appointment-requests/${id}/status`).set('X-CSRF-Token', csrf).send({ status: 'Confirmed' }),
    list: async () => (await client.get('/api/appointment-requests').expect(200)).body.requests,
  }
}

test('private agent offers review and only an authorized, consented submission creates a Pending request', async () => {
  const shopA = await createShop('fictional-studio', 'Haircut')
  const shopB = await createShop('fictional-school', 'Trial lesson')
  const availability = (await shopA.preview('Is Haircut available at 10:30 a.m.?')).body
  assert.match(availability.answer, /Haircut is available/u)
  assert.equal(availability.appointmentOffer, undefined)
  assert.deepEqual(await shopA.list(), [])

  const booking = (await shopA.preview('Book Haircut at 10:30 a.m.')).body
  const offer = booking.appointmentOffer
  assert.deepEqual(offer, { service: 'Haircut', date: futureDate, time: '10:30', timezone, slotStart: `${futureDate}T05:00:00.000Z` })
  // Dismissing the form makes no submission. The offer alone leaves the shop untouched.
  assert.deepEqual(await shopA.list(), [])
  await shopA.submit(offer, false).expect(400)
  await request(app).post('/api/appointment-requests').send({ ...offer, ...contact, consent: true }).expect(401)
  await shopA.client.post('/api/appointment-requests').send({ ...offer, ...contact, consent: true }).expect(403)
  assert.deepEqual(await shopA.list(), [])

  const key = randomUUID()
  // Use separate authenticated requests with the same key to exercise the atomic write guard.
  const responses = await Promise.all([shopA.submit(offer, true, key), shopA.submit(offer, true, key)])
  assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 201])
  responses.forEach(({ body }) => assert.deepEqual(body, { success: true }))
  const [pending, ...extra] = await shopA.list()
  assert.deepEqual(extra, [])
  assert.equal(pending.status, 'Pending')
  assert.equal(pending.preferredAt, offer.slotStart)
  assert.equal(pending.availabilityManaged, true)
  assert.equal(pending.name, contact.name)
  assert.deepEqual(await shopB.list(), [])
  await shopB.confirm(pending.id).expect(409)
  assert.equal(await Shop.countDocuments({ 'reservedSlots.0': { $exists: true } }), 0)

  const staleOffer = (await shopA.preview('Book Haircut at 11:30 a.m.')).body.appointmentOffer
  await shopA.submit(staleOffer).expect(201)
  const competitor = (await shopA.list()).find((item) => item.preferredAt === staleOffer.slotStart)
  await shopA.confirm(competitor.id).expect(200)
  await shopA.submit(staleOffer).expect(409)
  assert.equal((await shopA.list()).length, 2)
  assert.deepEqual(await shopB.list(), [])
  assert.equal(modelInputs.length, 3)
  for (const input of modelInputs) {
    assert.equal(input.includes(contact.name), false)
    assert.equal(input.includes(contact.phone), false)
  }
})
