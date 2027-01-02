import { loginOwner } from './ownerFixture.js'
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import mongoose from 'mongoose'
import request from 'supertest'
import app, { connectDatabase } from '../src/server.js'
import { buildSemanticCandidates } from '../src/services/knowledgeSearch.js'
import { testDatabaseUri } from './database.js'

const dbName = 'sr_faq_' + randomUUID().replaceAll('-', '')
const originalLimit = process.env.SHOPREPLY_MAX_FAQS
before(async () => {
  process.env.SHOPREPLY_MAX_FAQS = '10'
  await connectDatabase(testDatabaseUri(), { dbName })
})
after(async () => {
  if (originalLimit === undefined) delete process.env.SHOPREPLY_MAX_FAQS
  else process.env.SHOPREPLY_MAX_FAQS = originalLimit
  if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase()
  await mongoose.disconnect()
})

async function register(shopName) {
  const client = request.agent(app)
  const headers = { 'X-CSRF-Token': (await client.get('/api/auth/csrf')).body.csrfToken }
  await loginOwner(client, headers, { email: randomUUID() + '@example.test', password: randomUUID() })
  const read = async () => (await client.get('/api/shop').expect(200)).body.shop
  const save = (faqs, status = 200) => client.put('/api/shop').set(headers).send({ shopName, faqs }).expect(status)
  const preview = async question => (await client.post('/api/chat/preview').set(headers).send({ question }).expect(200)).body.answer
  const widget = async () => (await client.get('/api/widget').expect(200)).body.widget
  return { client, headers, read, save, preview, widget }
}

const rows = ['Watches', 'Bicycles', 'Pencils', 'Books', 'Stamps', 'Fabric', 'Ink', 'Envelopes', 'Flowers', 'Postage']
  .map((word, i) => ({ question: word + ' price?', answer: word + ' costs ₹' + (i + 10) + '.' }))
const blank = { question: ' ', answer: '' }
const fallback = 'I don’t have that information yet.'

test('new accounts start empty, validate complete distinct FAQs, and keep multilingual rows', async () => {
  const { read, client, save } = await register('Studio')
  assert.deepEqual((await read()).faqs, [])
  await client.get('/api/shop').expect('X-ShopReply-FAQ-Limit', '10')
  await save([blank, ...rows.slice(0, 5)])
  assert.deepEqual((await read()).faqs, rows.slice(0, 5))
  await save([{ question: 'Only question' }], 400)
  await save([{ answer: 'Only answer' }], 400)
  await save([rows[0], { question: ' WATCHES   price? ', answer: 'Second' }], 400)
  await save([...rows, { question: 'Extra', answer: 'Over the limit' }], 400)
  assert.deepEqual((await read()).faqs, rows.slice(0, 5))
  const multilingual = [
    { question: 'మీరు ఎప్పుడు తెరుస్తారు?', answer: 'ఉదయం 9 గంటలకు.' },
    { question: 'आपका पता क्या है?', answer: 'मुख्य मार्ग' },
    { question: 'Gift cards ఉన్నాయా?', answer: 'అవును, reception వద్ద.' },
  ]
  await save(multilingual)
  assert.deepEqual((await read()).faqs, multilingual)
})

test('publishing follows unchanged rows, rejects stale selections and never transfers across shops or edits', async () => {
  const a = await register('Paper Studio')
  const b = await register('Clock Studio')
  await a.save([...rows, blank])
  await b.save([{ ...rows[9], answer: 'Postage costs ₹89.' }])
  assert.deepEqual((await a.read()).faqs, rows)
  assert.deepEqual((await a.widget()).selectedFaqIndexes, [])
  const settings = { enabled: true, faqIndexes: [0, 2, 5, 9], timezone: 'Asia/Kolkata', callbackRequestsEnabled: true }
  const published = await a.client.put('/api/widget').set(a.headers).send(settings).expect(200)
  const id = published.body.widget.publicWidgetId
  const ask = async question => (await request(app).post('/api/public/widgets/' + id + '/chat')
    .send({ question }).expect(200)).body.answer
  assert.equal(await ask(rows[9].question), rows[9].answer)
  assert.equal(await b.preview(rows[9].question), 'Postage costs ₹89.')
  assert.deepEqual((await b.widget()).selectedFaqIndexes, [])
  assert.equal(await a.preview(rows[1].question), rows[1].answer)
  assert.equal(await ask(rows[1].question), fallback)

  await a.save([rows[9], rows[1], rows[2], rows[3]])
  assert.deepEqual((await a.widget()).selectedFaqIndexes, [0, 2])
  await a.client.put('/api/widget').set(a.headers)
    .set('X-ShopReply-Shop-Version', published.headers['x-shopreply-shop-version'])
    .send({ enabled: true, faqIndexes: [1] }).expect(409)
  assert.equal(await ask(rows[0].question), fallback)
  assert.equal(await ask(rows[9].question), rows[9].answer)
  await a.save([{ ...rows[9], answer: 'New price', previousIndex: 0 }, { ...rows[2], previousIndex: 2 }, rows[1]])
  const widget = await a.widget()
  assert.deepEqual(widget.selectedFaqIndexes, [1])
  assert.equal(widget.timezone, settings.timezone)
  assert.equal(widget.callbackRequestsEnabled, true)
  assert.equal(widget.publicWidgetId, id)
  assert.equal((await a.read()).shopName, 'Paper Studio')
  assert.equal(await ask(rows[9].question), fallback)
  assert.equal(await a.preview(rows[9].question), 'New price')
  assert.equal(await ask(rows[2].question), rows[2].answer)
  await a.save([rows[9], { ...rows[2], previousIndex: null }])
  assert.deepEqual((await a.widget()).selectedFaqIndexes, [])
  await a.save([blank])
  assert.deepEqual((await a.read()).faqs, [])
  assert.equal(await a.preview(rows[9].question), fallback)
  assert.equal(await ask(rows[2].question), fallback)
  await a.save(rows)
  assert.deepEqual((await a.widget()).selectedFaqIndexes, [])
  assert.equal(await b.preview(rows[9].question), 'Postage costs ₹89.')
})

test('bounded semantic selection considers FAQs beyond the first three with a full source pool', () => {
  const knowledgeSources = Array.from({ length: 12 }, () => ({ title: 'Studio', content: 'The store is near the library.' }))
  const candidates = buildSemanticCandidates({ faqs: rows, knowledgeSources }, 'How much is postage?')
  assert.equal(candidates.length, 15)
  assert.equal(candidates[0].answer, rows[9].answer)
})
