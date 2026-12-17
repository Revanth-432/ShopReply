import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'
import { test } from 'node:test'
import mongoose from 'mongoose'
import request from 'supertest'
import app, { connectDatabase } from '../src/server.js'
import Shop from '../src/models/Shop.js'
import { owner, readPath, route } from './notificationFixture.js'

const token = () => randomBytes(32).toString('hex')

test('one private notification per request, owner-only read receipts and persistent counts', async t => {
  const dbName = 'sr_notifications_' + randomUUID().replaceAll('-', '')
  assert.ok(process.env.SHOPREPLY_TEST_MONGODB_URI)
  await connectDatabase(process.env.SHOPREPLY_TEST_MONGODB_URI, { dbName })
  t.after(async () => {
    try {
      if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase()
    } finally { await mongoose.disconnect() }
  })
  const a = await owner(), b = await owner()
  await request(app).get(route).expect(401)
  assert.deepEqual(await a.list(), { notifications: [], unreadCount: 0 })
  const callbackKey = randomUUID()
  const cases = [
    ['callback-requests', callbackKey, { message: 'Private message' }],
    ['callback-requests', randomUUID(), { type: 'human_handoff', question: 'Private question?', conversationToken: token() }],
    ['appointment-requests', randomUUID(), { date: new Date(Date.now()+86400000*3).toISOString().slice(0,10),
      time: '12:00', service: 'Private service', statusToken: token() }],
  ]
  for (const args of cases) {
    const results = await Promise.all([a.submit(...args), a.submit(...args)])
    assert.deepEqual(results.map(r=>r.status).sort(),[200,201])
  }
  await b.submit('callback-requests', callbackKey, {}).expect(201)
  const before = await Shop.findById(a.shopId).lean()
  const feed = await a.list()
  assert.equal(feed.unreadCount, 3)
  assert.deepEqual(feed.notifications.map(n=>[n.kind,n.id]), [
    ['appointment',String(before.appointmentRequests[0]._id)],
    ['conversation',String(before.conversations[0]._id)],
    ['callback',String(before.leads[0]._id)],
  ])
  for (const n of feed.notifications) {
    assert.deepEqual(Object.keys(n).sort(), ['createdAt','id','kind','read'])
    assert.equal(n.read,false)
    assert.ok(Number.isFinite(Date.parse(n.createdAt)))
  }
  const id = feed.notifications[0].id
  const other = await b.list()
  assert.equal(other.unreadCount,1)
  await b.client.get(route + '?shopId=' + a.shopId).expect(200,other)
  await b.read(id).send({shopId:a.shopId}).expect(404)
  await request(app).patch(readPath(id)).expect(401)
  await a.client.patch(readPath(id)).expect(403)
  await a.read('invalid').expect(404)
  assert.deepEqual(await a.list(),feed)
  await Promise.all([a.read(id).expect(204), a.read(id).expect(204)])
  await a.signInAgain()
  const after = await a.list()
  assert.equal(after.unreadCount,2)
  assert.equal(after.notifications[0].read,true)
  for (const args of cases) await a.submit(...args).expect(200)
  assert.deepEqual(await a.list(),after)
  for (const n of after.notifications) await a.read(n.id).expect(204)
  assert.equal((await a.list()).unreadCount,0)
  assert.deepEqual(await b.list(),other)
  const saved = await Shop.findById(a.shopId).lean()
  for (const field of ['leads','conversations','appointmentRequests']) assert.deepEqual(saved[field], before[field])
})
