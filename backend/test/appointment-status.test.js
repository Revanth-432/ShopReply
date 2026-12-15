import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import mongoose from 'mongoose'
import request from 'supertest'
import app, { connectDatabase } from '../src/server.js'
import Shop from '../src/models/Shop.js'

const databaseName = 'sr_status_' + randomBytes(12).toString('hex')
const date = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10)
const timezone = 'Asia/Kolkata'
const slotStart = date + 'T05:00:00.000Z'
const details = { name: 'Fictional Visitor', phone: '+1 202 555 0102', consent: true }
const secret = () => randomBytes(32).toString('hex')
const lookup = (widgetId, token) => request(app).post('/api/public/appointment-status').send({ widgetId, token })

before(async () => {
  await connectDatabase(process.env.SHOPREPLY_TEST_MONGODB_URI || process.env.MONGODB_URI, { dbName: databaseName })
})

after(async () => {
  try {
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === databaseName) await mongoose.connection.dropDatabase()
  } finally {
    await mongoose.disconnect()
  }
})

async function setup(shopName, scheduled) {
  const owner = request.agent(app)
  const csrf = (await owner.get('/api/auth/csrf').expect(200)).body.csrfToken
  await owner.post('/api/auth/register').set('X-CSRF-Token', csrf)
    .send({ email: randomUUID() + '@example.test', password: randomUUID() }).expect(201)
  await owner.get('/api/shop').expect(200)
  await owner.put('/api/shop').set('X-CSRF-Token', csrf)
    .send({ shopName, faqs: [{ question: 'Hours?', answer: 'On request' }] }).expect(200)
  const response = await owner.put('/api/widget').set('X-CSRF-Token', csrf).send({
    enabled: true, faqIndexes: [0], appointmentRequestsEnabled: true, timezone,
    availabilityEnabled: scheduled, availabilityStaffName: 'Demo Staff', availabilityServiceName: 'Workshop',
    weeklyWorkingHours: Array.from({ length: 7 }, (_, dayOfWeek) => ({
      dayOfWeek, enabled: true, startTime: '09:00', endTime: '14:00',
    })),
  }).expect(200)
  const widgetId = response.body.widget.publicWidgetId
  const service = scheduled ? 'Workshop' : 'Consultation'
  return {
    widgetId,
    submit: (statusToken, key = randomUUID(), extra = {}) => request(app)
      .post('/api/public/widgets/' + widgetId + '/appointment-requests').set('Idempotency-Key', key)
      .send({ ...details, service, date, time: '10:30', ...(scheduled && { slotStart }), statusToken, ...extra }),
    list: async () => (await owner.get('/api/appointment-requests').expect(200)).body.requests,
    decide: (id, status) => owner.patch('/api/appointment-requests/' + id + '/status').set('X-CSRF-Token', csrf).send({ status }),
    verify: async (token, status, slotReserved = false) => {
      const result = await lookup(widgetId, token).expect(200).expect('Cache-Control', 'no-store')
      assert.deepEqual(result.body, { shopName, service, preferredAt: slotStart, timezone, status, slotReserved })
      assert.equal(result.headers['set-cookie'], undefined)
    },
  }
}

test('links follow one public request across retries, conflicting decisions and two shops', async () => {
  const a = await setup('Fictional Makers', true)
  const b = await setup('Fictional Advisors', false)
  const key = randomUUID()
  const token = secret()
  await a.submit(token, key, { consent: false }).expect(400)
  await a.submit('bad').expect(400)
  assert.deepEqual(await a.list(), [])
  const retries = await Promise.all([a.submit(token, key), a.submit(token, key)])
  assert.deepEqual(retries.map(r => r.status).sort(), [200, 201])
  for (const result of retries) assert.deepEqual(result.body, { success: true })
  const [first, ...rest] = await a.list()
  assert.deepEqual(rest, [])
  assert.equal(first.statusTokenHash, undefined)
  assert.deepEqual(await b.list(), [])
  const stored = await Shop.findOne({ publicWidgetId: a.widgetId }).lean()
  assert.equal(JSON.stringify(stored).includes(token), false)
  const hash = stored.appointmentRequests[0].statusTokenHash
  assert.match(hash, /^[a-f0-9]{64}$/)
  await a.verify(token, 'Pending')

  const replacement = secret()
  await a.submit(replacement, key).expect(404)
  await a.submit(token).expect(404)
  await b.decide(first.id, 'Confirmed').expect(409)
  const other = secret()
  await b.submit(other, key).expect(201)
  const [requestOnly] = await b.list()
  await b.decide(requestOnly.id, 'Confirmed').expect(200)
  await b.verify(other, 'Confirmed')
  const invalid = (await lookup(a.widgetId, secret()).expect(404)).body
  for (const bad of [first.id, details.phone, hash, key, replacement, other, undefined, { $ne: null }]) {
    await lookup(a.widgetId, bad).expect(404, invalid)
  }
  await lookup(b.widgetId, token).expect(404, invalid)
  await lookup('0'.repeat(32), token).expect(404, invalid)
  await request(app).post('/api/public/appointment-status').send({ widgetId: a.widgetId, requestId: first.id, phone: details.phone }).expect(404, invalid)
  await request(app).patch('/api/public/appointment-status').send({ widgetId: a.widgetId, token, status: 'Confirmed' }).expect(404)
  await a.verify(token, 'Pending')

  const competing = secret()
  await a.submit(competing).expect(201)
  const second = (await a.list()).find(item => item.id !== first.id)
  await a.decide(first.id, 'Confirmed').expect(200)
  await a.verify(token, 'Confirmed', true)
  await a.submit(token, key).expect(200, { success: true })
  await a.decide(second.id, 'Confirmed').expect(409)
  await a.verify(competing, 'Pending')
  await a.decide(second.id, 'Declined').expect(200)
  await a.verify(competing, 'Declined')
  await a.verify(token, 'Confirmed', true)
  assert.equal((await a.list()).length, 2)

  // A different request's reservation at the same time cannot prove this one.
  await Shop.updateOne({ publicWidgetId: a.widgetId }, { $set: { 'reservedSlots.0.requestId': second.id } })
  await a.verify(token, 'Confirmed', false)
})

test('status checks are rate limited even for invalid links', async () => {
  for (let i = 0; i <= 30; i++) {
    const result = await lookup('0'.repeat(32), secret())
    if (result.status === 429) return
    assert.equal(result.status, 404)
  }
  assert.fail('A 31st lookup in one minute must be rate limited')
})
