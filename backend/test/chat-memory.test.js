import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import mongoose from 'mongoose'
import request from 'supertest'
import app, { connectDatabase } from '../src/server.js'
import ChatMemory from '../src/models/ChatMemory.js'
import { noKnowledgeAnswer } from '../src/services/knowledgeSearch.js'

const key = () => randomBytes(16).toString('hex')

test('follow-ups in the widget and standard preview', async t => {
  const dbName = 'sr_memory_' + key()
  const uri = process.env.SHOPREPLY_TEST_MONGODB_URI
  assert.ok(uri, 'Set SHOPREPLY_TEST_MONGODB_URI to a test database')
  await connectDatabase(uri, { dbName })
  t.after(async () => {
    if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  })

  async function setup() {
    const agent = request.agent(app)
    const headers = { 'X-CSRF-Token': (await agent.get('/api/auth/csrf')).body.csrfToken }
    await agent.post('/api/auth/register').set(headers).send({ email: key() + '@example.test', password: key() }).expect(201)
    await agent.put('/api/shop').set(headers).send({ shopName: 'Test Salon', faqs: [
      { question: 'What are your opening hours?', answer: 'Open from 10 to 7. Closed on Sundays.' },
      { question: 'What are your payment options?', answer: 'We accept cash and UPI.' },
      { question: 'Where is parking?', answer: 'Free parking is available behind the shop.' },
    ] }).expect(200)
    const widget = await agent.put('/api/widget').set(headers).send({ enabled: true, faqIndexes: [0, 1, 2], appointmentRequestsEnabled: true, timezone: 'Asia/Kolkata' }).expect(200)
    const url = '/api/public/widgets/' + widget.body.widget.publicWidgetId + '/chat'
    return {
      async note(content) {
        const response = await agent.post('/api/knowledge-sources').set(headers).send({ title: 'Menu', content }).expect(201)
        const url = '/api/knowledge-sources/' + response.body.source.id + '/publication'
        return published => agent.patch(url).set(headers).send({ published }).expect(200)
      },
      ask: async (question, chatId) => (await request(app).post(url).send({ question, chatId }).expect(200)).body,
      preview: async (question, chatId) => (await agent.post('/api/chat/preview').set(headers).send({ question, chatId }).expect(200)).body,
      add: async item => (await agent.post('/api/catalogue').set(headers).send({ ...item, customerVisible: true }).expect(201)).body.item.id,
      edit: (id, body) => agent.patch('/api/catalogue/' + id).set(headers).send(body).expect(200),
    }
  }
  const salon = await setup()
  const other = await setup()
  const spa = { name: 'Hair Spa', type: 'service', price: '600', description: 'A 45 minute treatment.' }
  const spaId = await salon.add(spa)
  const cutId = await salon.add({ name: 'Haircut', type: 'service', price: '400', description: 'Includes blow dry.' })
  await salon.add({ name: 'Oil', type: 'product', price: '200', description: 'Small bottle.' })
  const id = key()
  const ask = query => salon.ask(query, id)

  await t.test('item, ordinal, clarification, comparison and budget', async () => {
    const first = await ask('Show me your services')
    assert.equal(first.catalogue.items.length, 2)
    assert.ok(!JSON.stringify(first).includes(spaId))
    assert.match((await ask('How much is it?')).answer, /Which item/)
    assert.match((await ask('What about the second one?')).answer, /Hair Spa/)
    assert.equal((await ask('how much does it cost?')).answer, 'Hair Spa costs ₹600.')
    assert.match((await ask('How long does it take?')).answer, /45 minute/)
    assert.equal((await ask('Can I book it?')).requestedService, 'Hair Spa')
    assert.equal((await ask('Is it available?')).handoffQuestion, 'Is Hair Spa available?')
    assert.match((await ask('first one')).answer, /Haircut/)
    assert.equal((await ask('How long does it take?')).handoffQuestion, 'How long does Haircut take?')
    assert.match((await ask('Which is cheapest?')).answer, /Haircut/)
    assert.match((await ask('Under ₹500?')).answer, /Haircut/)
    await ask('Do u offer hair spa?')
    await ask('Thanks!')
    assert.equal((await ask('price?')).answer, 'Hair Spa costs ₹600.')
    assert.deepEqual((await ask('Anything cheaper?')).catalogue.items.map(i => i.name), ['Haircut'])
  })

  await t.test('session boundaries, current prices, original list positions and withdrawals', async () => {
    await ask('services')
    await salon.edit(spaId, { ...spa, price: '299.50' })
    assert.match((await ask('option 2')).answer, /Hair Spa/)
    assert.equal((await ask('how much?')).answer, 'Hair Spa costs ₹299.50.')
    assert.match((await salon.ask('how much?', key())).answer, /Which product/)
    assert.match((await other.ask('how much?', id)).answer, /Which product/)
    assert.match((await salon.preview('how much?', id)).answer, /Which product/)
    await salon.preview('Haircut', id)
    assert.equal((await salon.preview('how much?', id)).answer, 'Haircut costs ₹400.')
    assert.equal((await ask('how much?')).answer, 'Hair Spa costs ₹299.50.')
    await salon.edit(spaId + '/publication', { published: true, customerVisible: false })
    assert.match((await ask('how much is it?')).answer, /no longer/)
    assert.match((await ask('first one')).answer, /Haircut/)
    await salon.edit(cutId + '/publication', { published: false })
    assert.match((await ask('tell me more')).answer, /no longer/)
  })

  await t.test('named service from a published knowledge source is looked up again', async () => {
    const publish = await salon.note('We offer a scalp massage for ₹350 lasting 20 minutes.')
    await publish(true)
    assert.match((await ask('Do you offer a scalp massage?')).answer, /scalp massage/)
    assert.match((await ask('how much does it cost?')).answer, /₹350/)
    assert.match((await ask('How long does it take?')).answer, /20 minutes/)
    await publish(false)
    assert.doesNotMatch((await ask('How much?')).answer, /₹350/)
  })

  await t.test('topic changes, no guessed facts and expiry before TTL cleanup', async () => {
    await ask('Oil')
    await ask('What are your opening hours?')
    assert.match((await ask('And Sunday?')).answer, /Closed on Sundays/)
    assert.doesNotMatch((await ask('how much?')).answer, /Oil/)
    await ask('What are your payment options?')
    assert.match((await ask('what about UPI?')).answer, /UPI/)
    await ask('Where is parking?')
    assert.match((await ask('Is it free?')).answer, /Free parking/)
    await ask('Oil')
    const stored = JSON.stringify(await ChatMemory.find().lean())
    assert.ok(!stored.includes('Oil') && !stored.includes(id) && !stored.includes('Haircut'))
    await ChatMemory.updateMany({}, { $set: { expiresAt: new Date(0) } })
    assert.match((await ask('how much?')).answer, /Which product/)
    assert.equal((await salon.ask('how much?', { forged: 'Oil' })).answer, noKnowledgeAnswer)
  })
})
