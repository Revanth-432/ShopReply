import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, mock, test } from 'node:test'
import { ChatGoogleGenerativeAI } from '@langchain/google-genai'
import mongoose from 'mongoose'
import request from 'supertest'
import KnowledgeGap from '../src/models/KnowledgeGap.js'
import Shop from '../src/models/Shop.js'
import app, { connectDatabase } from '../src/server.js'

const question = 'Do you offer student discounts?'
const knownAnswer = 'Students get 10% off with a valid student ID.'
const databaseName = `sr_gaps_${randomUUID().replaceAll('-', '')}`
const bookedDate = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10)
const closedDate = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10)
const laterClock = '10:30'
const modelInputs = []
const demoEnv = { SHOPREPLY_AGENT_ENABLED: 'true', SHOPREPLY_AGENT_GEMINI_API_KEY: 'fictional-key', SEMANTIC_MODEL_API_KEY: '' }
const previousEnv = Object.fromEntries(Object.keys(demoEnv).map((name) => [name, process.env[name]]))

before(async () => {
  const uri = process.env.SHOPREPLY_TEST_MONGODB_URI || process.env.MONGODB_URI
  assert.ok(uri, 'Set SHOPREPLY_TEST_MONGODB_URI or configure MONGODB_URI for isolated knowledge gap tests')
  await connectDatabase(uri, { dbName: databaseName })
  Object.assign(process.env, demoEnv)
  mock.method(ChatGoogleGenerativeAI.prototype, 'withStructuredOutput', (schema) => ({
    async invoke(messages) {
      const input = JSON.parse(messages[1].content)
      modelInputs.push(input)
      const { question: asked } = input
      if (asked === 'Simulate provider failure') throw new Error('Fictional provider error')
      const appointmentDate = asked.includes('booked day') ? bookedDate : (asked.includes('closed day') ? closedDate : null)
      return schema.parse({
        intent: asked === 'Can I speak to a person?' ? 'human_handoff' : appointmentDate ? 'both' : 'knowledge',
        replyLanguage: 'en', knowledgeQuery: question, catalogue: null, appointmentRequested: false,
        serviceChoice: appointmentDate ? 'single_service' : null, serviceName: null,
        date: appointmentDate, time: appointmentDate ? laterClock : null,
      })
    },
  }))
})

after(async () => {
  mock.restoreAll()
  for (const [name, value] of Object.entries(previousEnv)) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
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
  return {
    client, csrf,
    async preview(text, agentMode = true) {
      return (await client.post('/api/chat/preview').set('X-CSRF-Token', csrf).send({ question: text, agentMode }).expect(200)).body
    },
    list: async () => (await client.get('/api/knowledge-gaps').expect(200)).body.gaps,
    save: (offer, reviewedQuestion, reviewed = true) => client.post('/api/knowledge-gaps').set('X-CSRF-Token', csrf)
      .send({ offer, question: reviewedQuestion, reviewed }),
    resolve: (id) => client.patch(`/api/knowledge-gaps/${id}/resolve`).set('X-CSRF-Token', csrf),
  }
}

test('a reviewed gap is counted, answered through the published FAQ flow, and resolved only by its owner', async () => {
  const first = await owner('fictional-bookshop')
  const second = await owner('fictional-cycle-shop')
  const initial = await first.preview(question)
  assert.match(initial.answer, /couldn’t find that/u)
  assert.ok(initial.knowledgeGapOffer)
  assert.ok((await second.preview(question)).knowledgeGapOffer)
  const beforeSaveCalls = modelInputs.length
  assert.deepEqual(await first.list(), [])
  assert.deepEqual(await second.list(), [])
  await request(app).get('/api/knowledge-gaps').expect(401)
  await first.client.post('/api/knowledge-gaps').send({ offer: initial.knowledgeGapOffer, question, reviewed: true }).expect(403)
  await first.save(initial.knowledgeGapOffer, question, false).expect(400)
  await first.save(initial.knowledgeGapOffer, `${question} My phone is +1 (202) 555-0153.`).expect(400)
  await first.save(initial.knowledgeGapOffer, `${question} See order ABC-123.`).expect(400)
  await first.client.post('/api/knowledge-gaps').set('X-CSRF-Token', first.csrf)
    .send({ offer: initial.knowledgeGapOffer, question, reviewed: true, transcript: ['Private message'] }).expect(400)
  await second.save(initial.knowledgeGapOffer, question).expect(403)
  assert.equal(modelInputs.length, beforeSaveCalls)
  assert.deepEqual(await first.list(), [])

  const firstSave = (await first.save(initial.knowledgeGapOffer, question).expect(200)).body.gap
  assert.equal(firstSave.count, 1)
  assert.equal(firstSave.status, 'Open')
  assert.equal(firstSave.question, question)
  const secondOffer = (await first.preview(question)).knowledgeGapOffer
  const secondSave = (await first.save(secondOffer, '  DO YOU OFFER   STUDENT DISCOUNTS  ').expect(200)).body.gap
  assert.equal(secondSave.id, firstSave.id)
  assert.equal(secondSave.count, 2)
  assert.ok(Date.parse(secondSave.lastSeenAt) >= Date.parse(firstSave.lastSeenAt))
  assert.deepEqual(await first.list(), [secondSave])
  assert.deepEqual(await second.list(), [])
  await second.resolve(firstSave.id).expect(404)
  assert.equal((await first.list())[0].status, 'Open')
  assert.equal(await KnowledgeGap.countDocuments(), 1)
  const saved = await KnowledgeGap.findById(firstSave.id).lean()
  assert.deepEqual(Object.keys(saved).sort(), ['__v', '_id', 'count', 'lastSeenAt', 'question', 'questionKey', 'shopId', 'status'])
  const unchangedShop = (await first.client.get('/api/shop').expect(200)).body.shop
  assert.equal(unchangedShop.faqs.some((faq) => faq.question === question), false)

  await first.client.put('/api/shop').set('X-CSRF-Token', first.csrf).send({ shopName: 'Fictional Bookshop', faqs: [{ question, answer: knownAnswer }] }).expect(200)
  const draftOnly = await first.preview(question)
  assert.ok(draftOnly.knowledgeGapOffer)
  assert.doesNotMatch(draftOnly.answer, /10% off/u)
  await first.client.put('/api/widget').set('X-CSRF-Token', first.csrf).send({ enabled: false, faqIndexes: [0] }).expect(200)
  const answered = await first.preview(question)
  assert.equal(answered.answer, knownAnswer)
  assert.equal(answered.knowledgeGapOffer, undefined)
  const beforeResolveCalls = modelInputs.length
  const resolved = (await first.resolve(firstSave.id).expect(200)).body.gap
  assert.equal(resolved.status, 'Resolved')
  assert.equal(resolved.count, 2)
  assert.deepEqual(await first.list(), [resolved])
  assert.equal(modelInputs.length, beforeResolveCalls)
  assert.ok(modelInputs.every((input) => Object.keys(input).sort().join(',') === 'question,shopContext'))
})

test('booked or closed schedule results, provider failures, human requests, and the standard preview carry no gap offer', async () => {
  const fixture = await owner('fictional-appointment-shop')
  const shopName = 'Fictional Appointment and Test Schedule'
  await fixture.client.put('/api/shop').set('X-CSRF-Token', fixture.csrf).send({ shopName, faqs: [] }).expect(200)
  const bookedDay = new Date(`${bookedDate}T00:00:00.000Z`).getUTCDay()
  await Shop.updateOne({ shopName }, { $set: {
    timezone: 'Asia/Kolkata', availabilityEnabled: true, availabilityServiceName: 'Fictional Service',
    weeklyWorkingHours: [{ dayOfWeek: bookedDay, enabled: true, startTime: '09:00', endTime: '14:00' }],
    reservedSlots: [{ slotStart: `${bookedDate}T05:00:00.000Z`, requestId: new mongoose.Types.ObjectId() }],
  } })

  for (const [asked, expected] of [['Is 10:30 on the booked day free?', /already booked/u], ['Is 10:30 on the closed day free?', /outside the shop’s working hours/u]]) {
    const reply = await fixture.preview(asked)
    assert.match(reply.answer, expected)
    assert.equal(reply.knowledgeGapOffer, undefined)
  }
  const handoff = await fixture.preview('Can I speak to a person?')
  assert.equal(handoff.handoffOffered, true)
  assert.equal(handoff.knowledgeGapOffer, undefined)
  const failure = await fixture.preview('Simulate provider failure')
  assert.equal(failure.agentStatus, 'agent_failure')
  assert.equal(failure.knowledgeGapOffer, undefined)
  assert.equal((await fixture.preview(question, false)).knowledgeGapOffer, undefined)
  assert.deepEqual(await fixture.list(), [])
})
