import { loginOwner } from './ownerFixture.js'
import { testDatabaseUri } from './database.js'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { after, before } from 'node:test'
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
  await connectDatabase(testDatabaseUri(), { dbName: databaseName })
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
  await loginOwner(owner, { 'X-CSRF-Token': csrf }, { email: randomUUID() + '@example.test', password: randomUUID() })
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
    retry: id => owner.post('/api/appointment-requests/'+id+'/retry-email').set('X-CSRF-Token', csrf),
    decide: (id, status) => owner.patch('/api/appointment-requests/' + id + '/status').set('X-CSRF-Token', csrf).send({ status }),
    verify: async (token, status, slotReserved = false) => {
      const result = await lookup(widgetId, token).expect(200).expect('Cache-Control', 'no-store')
      assert.deepEqual(result.body, { shopName, service, preferredAt: slotStart, timezone, status, slotReserved })
      assert.equal(result.headers['set-cookie'], undefined)
    },
  }
}

export { app, details, secret, lookup, setup }
