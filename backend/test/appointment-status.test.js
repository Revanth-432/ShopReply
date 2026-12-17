import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import request from 'supertest'
import Shop from '../src/models/Shop.js'
import { app, details, secret, lookup, setup } from './appointmentFixture.js'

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
