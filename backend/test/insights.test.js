import { loginOwner } from './ownerFixture.js'
import { testDatabaseUri } from './database.js'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import mongoose from 'mongoose'
import request from 'supertest'
import app, { connectDatabase } from '../src/server.js'
import Shop from '../src/models/Shop.js'
import KnowledgeGap from '../src/models/KnowledgeGap.js'

async function owner() {
  const client = request.agent(app)
  const token = (await client.get('/api/auth/csrf')).body.csrfToken
  await loginOwner(client, { 'X-CSRF-Token': token }, { email: randomUUID() + '@example.test', password: randomUUID() })
  const id = (await client.get('/api/shop').expect(200)).body.shop.id
  return { client, id }
}

test('Insights shows only the signed-in shop’s totals and five most repeated open questions', async t => {
  const dbName = 'sr_insights_' + randomUUID().replaceAll('-', '')
  await connectDatabase(testDatabaseUri(), { dbName })
  t.after(async () => {
    try {
      if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase()
    } finally { await mongoose.disconnect() }
  })
  await request(app).get('/api/insights').expect(401)
  const a = await owner()
  const b = await owner()
  const contact = { name: 'Private example', phone: '2025550123' }
  await Shop.updateOne({ _id: a.id }, { $set: {
    leads: ['callback', 'callback', 'human_handoff'].map((type, index) => ({
      ...contact, type, idempotencyKey: randomUUID(), status: index ? 'New' : 'Closed',
    })),
    appointmentRequests: ['Pending', 'Confirmed', 'Confirmed', 'Confirmed', 'Declined'].map(status => ({
      ...contact, service: 'Tour', status, preferredAt: new Date(), timezone: 'UTC', idempotencyKey: randomUUID(),
    })),
  } })
  await KnowledgeGap.insertMany([2, 6, 4, 99, 1, 3, 5].map(count => ({
    shopId: a.id, questionKey: String(count), question: 'Question ' + count, count,
    lastSeenAt: new Date(), status: count === 99 ? 'Resolved' : 'Open',
  })))
  await b.client.get('/api/insights?shopId=' + a.id).expect(200, {
    callbacks: 0, pending: 0, confirmed: 0, openGaps: [],
  })
  await KnowledgeGap.create({ shopId: b.id, questionKey: 'other', question: 'Other shop?', count: 50, status: 'Open', lastSeenAt: new Date() })
  await a.client.get('/api/insights?shopId=' + b.id).expect('Cache-Control', 'no-store').expect(200, {
    callbacks: 2, pending: 1, confirmed: 3,
    openGaps: [6, 5, 4, 3, 2].map(count => ({ question: 'Question ' + count, count })),
  })
  await b.client.get('/api/insights').expect(200, {
    callbacks: 0, pending: 0, confirmed: 0, openGaps: [{ question: 'Other shop?', count: 50 }],
  })
})
