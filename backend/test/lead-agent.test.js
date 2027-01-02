import { loginOwner } from './ownerFixture.js'
import { saveTestFaq } from './faqFixture.js'
import { testDatabaseUri } from './database.js'
import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { ChatGoogleGenerativeAI } from '@langchain/google-genai'
import mongoose from 'mongoose'
import request from 'supertest'
import app, { connectDatabase } from '../src/server.js'
import Shop from '../src/models/Shop.js'
import { suggestLead } from '../src/services/leadAgent.js'

test('the exact tour pricing inquiry produces a quote step and failures identify the correct stage', async () => {
  const excerpt = 'How much is a guided tour for four people?'
  const valid = {
    category: 'Pricing', evidence: 'How much', subject: 'guided tour',
    preferredDate: '', preferredTime: '', missing: [],
  }
  const model = { withStructuredOutput: () => ({ invoke: async () => valid }) }
  const result = await suggestLead(model, excerpt, 4500)
  assert.equal(result.category, 'Pricing')
  assert.match(result.nextStep, /price.*quote/)
  for (const [stage, invoke] of [
    ['gemini_call', async () => { throw new Error('Provider unavailable') }],
    ['output_parsing', async (_, options) => {
      options.callbacks[0].handleLLMEnd()
      throw new Error('Invalid JSON')
    }],
    ['output_parsing', async () => ({ ...valid, category: 'Unknown' })],
    ['suggestion_validation', async () => ({ ...valid, preferredDate: 'Monday' })],
  ]) {
    const trace = {}
    await assert.rejects(suggestLead({ withStructuredOutput: () => ({ invoke }) }, excerpt, 4500, trace))
    assert.deepEqual(trace, { stage })
  }
})

async function owner() {
  const client = request.agent(app)
  const csrf = (await client.get('/api/auth/csrf')).body.csrfToken
  await loginOwner(client, { 'X-CSRF-Token': csrf }, { email: randomUUID() + '@example.test', password: randomUUID() })
  await saveTestFaq(client, csrf)
  const { body } = await client.put('/api/widget').set('X-CSRF-Token', csrf)
    .send({ enabled: true, faqIndexes: [0], callbackRequestsEnabled: true }).expect(200)
  const widget = '/api/public/widgets/' + body.widget.publicWidgetId
  return { client, csrf, widget }
}

test('only the owner can review an approved callback excerpt, with no business writes', async t => {
  const dbName = 'sr_review_' + randomBytes(12).toString('hex')
  await connectDatabase(testDatabaseUri(), { dbName })
  const previous = process.env.SHOPREPLY_AGENT_GEMINI_API_KEY
  process.env.SHOPREPLY_AGENT_GEMINI_API_KEY = 'fictional'
  t.after(async () => {
    if (previous === undefined) delete process.env.SHOPREPLY_AGENT_GEMINI_API_KEY
    else process.env.SHOPREPLY_AGENT_GEMINI_API_KEY = previous
    try {
      if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase()
    } finally { await mongoose.disconnect() }
  })
  const inputs = []
  const fields = { subject: 'tour', preferredDate: '', preferredTime: '' }
  let output = { ...fields, category: 'Pricing', evidence: 'How much', missing: ['Product or service', 'Preferred date'] }
  t.mock.method(ChatGoogleGenerativeAI.prototype, 'withStructuredOutput', () => ({
    async invoke(messages, options) {
      assert.equal(options.timeout, 12_000)
      assert.ok(options.signal instanceof AbortSignal)
      inputs.push(messages)
      if (!output) throw new Error('Private provider error')
      return output
    },
  }))
  const a = await owner()
  const b = await owner()
  const contact = { name: 'River Example', phone: '+1 202 555 0144', consent: true }
  const capture = data => request(app).post(a.widget + '/callback-requests').set('Idempotency-Key', randomUUID())
    .send({ ...contact, ...data }).expect(201)
  const inquiry = 'How much to book a tour for four?'
  await capture({ message: inquiry + ' Code PRIVATE. River Example, +1 202 555 0144, river@example.test ' + 'x'.repeat(260) + 'TAIL' })
  await capture({ type: 'human_handoff', question: 'Private conversation?', conversationToken: randomBytes(32).toString('hex') })
  const { leads } = (await a.client.get('/api/leads').expect(200)).body
  const url = type => '/api/leads/' + leads.find(l => l.type === type).id + '/review'
  const path = url('callback')
  const tour = 'How much is a guided tour for four people?'
  await request(app).post(b.widget + '/callback-requests').set('Idempotency-Key', randomUUID())
    .send({ ...contact, message: tour + ' Private reference. River Example, +1 202 555 0144, river@example.test' }).expect(201)
  const [lead] = (await b.client.get('/api/leads').expect(200)).body.leads
  const before = await Shop.find().sort('_id').lean()
  const { excerpt } = (await a.client.get(path).expect('Cache-Control', 'no-store').expect(200)).body
  assert.equal(excerpt.length, 240)
  assert.doesNotMatch(excerpt, /River|Example|202|@|TAIL/)
  const approved = { approved: true, excerpt: inquiry + ' [redacted]' }
  const send = (actor, data = approved, route = path) => actor.client.post(route).set('X-CSRF-Token', actor.csrf).send(data)
  await request(app).get(path).expect(401)
  await request(app).post(path).send(approved).expect(401)
  await b.client.get(path).expect(404)
  await send(b).expect(404)
  await a.client.get(url('human_handoff')).expect(404)
  await send(a, approved, url('human_handoff')).expect(404)
  await a.client.post(path).send(approved).expect(403)
  await send(a, { ...approved, approved: false }).expect(400)
  await send(a, { ...approved, excerpt: contact.name }).expect(400)
  await send(a, { ...approved, phone: contact.phone }).expect(400)
  await send(a, { ...approved, excerpt: '[redacted]' }).expect(200, { suggestion: null })
  assert.deepEqual(inputs, [])
  const { suggestion } = (await send(a).expect(200)).body
  assert.equal(suggestion.category, 'Pricing')
  assert.deepEqual(suggestion.missing, ['Preferred date'])
  assert.match(suggestion.nextStep, /preferred date/)
  assert.deepEqual(inputs[0].slice(1), [{ role: 'user', content: approved.excerpt }])
  assert.doesNotMatch(JSON.stringify(inputs), /River|Example|0144|river@|PRIVATE|Private conversation/)
  output = { ...fields, category: 'Insufficient', evidence: '', missing: [] }
  await send(a).expect(200, { suggestion: null })
  output = { ...fields, category: 'Scheduling', evidence: 'booked tomorrow', missing: [] }
  await send(a).expect(503)
  output = null
  const failure = await send(a).expect(503)
  assert.doesNotMatch(failure.text, /Private provider/)

  const review = '/api/leads/' + lead.id + '/review'
  const followUp = '/api/leads/' + lead.id + '/follow-up'
  const draftInput = { approved: true, excerpt: tour + ' [redacted]' }
  const calls = inputs.length
  await a.client.get(review).expect(404)
  await send(a, draftInput, followUp).expect(404)
  await request(app).post(followUp).send(draftInput).expect(401)
  await b.client.post(followUp).send(draftInput).expect(403)
  await send(b, { ...draftInput, approved: false }, followUp).expect(400)
  await send(b, { ...draftInput, excerpt: contact.phone }, followUp).expect(400)
  const prepared = await b.client.get(review).expect(200)
  assert.doesNotMatch(prepared.body.excerpt, /River|Example|0144|@/)
  assert.equal(inputs.length, calls)
  output = { ...fields, category: 'Pricing', evidence: 'How much', subject: 'guided tour',
    groupSize: 'four people', bookableActivity: true, missing: ['Group size', 'Preferred date'] }
  const response = await send(b, draftInput, followUp).expect('Cache-Control', 'no-store').expect(200)
  assert.deepEqual(inputs.at(-1).slice(1), [{ role: 'user', content: draftInput.excerpt }])
  assert.match(response.body.draft, /preferred date.*pricing/)
  assert.equal(response.body.draft.match(/\?/g).length, 1)
  assert.doesNotMatch(response.body.draft, /\d|₹|\$|discount|available|confirmed|Private|River|@/i)
  output = { ...output, subject: 'Unverified quote' }
  await send(b, draftInput, followUp).expect(503)
  output = null
  const draftError = await send(b, draftInput, followUp).expect(503)
  assert.match(draftError.body.error, /Could not generate a follow-up draft/)
  assert.deepEqual(await Shop.find().sort('_id').lean(), before)
})
