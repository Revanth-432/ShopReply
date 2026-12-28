import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import mongoose from 'mongoose'
import request from 'supertest'
import app, { connectDatabase } from '../src/server.js'

const key = () => randomBytes(16).toString('hex')

test('Romanized Telugu and Hindi with existing catalogue and knowledge data', async t => {
  const dbName = 'sr_mixed_' + key()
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
    }
  }
  const salon = await setup()
  const spa = { name: 'Hair Spa', type: 'service', price: '600', description: 'A 45 minute treatment.' }
  await salon.add(spa)
  await salon.add({ name: 'Haircut', type: 'service', price: '400', description: 'Includes blow dry.' })
  const turn = key()
  const customer = query => salon.ask(query, turn)
  assert.equal((await customer('mi store eppudu open?')).answer, 'Open from 10 to 7. Closed on Sundays.')
  assert.equal((await salon.preview('mee shop timings enti?', turn)).answer, 'Open from 10 to 7. Closed on Sundays.')
  assert.equal((await customer('mee daggara em services unnayi?')).catalogue.title, 'Maa services')
  assert.match((await customer('rendo di chupinchandi')).answer, /Hair Spa/)
  assert.equal((await customer('dani price entha?')).answer, 'Hair Spa price ₹600.')
  assert.equal((await customer('iska price kitna hai?')).answer, 'Hair Spa ka price ₹600 hai.')
  assert.equal((await customer('how much is it?')).answer, 'Hair Spa costs ₹600.')
  assert.equal((await customer('idi book cheyacha?')).requestedService, 'Hair Spa')
  assert.doesNotMatch((await salon.preview('dani price entha?', turn)).answer, /₹600/)
  assert.equal((await customer('hair spa unda?')).catalogue.items[0].price, '₹600')
  assert.equal((await customer('500 lopu services unnaya?')).catalogue.items.length, 1)
  const publish = await salon.note('Q: Do you offer a student discount?\nA: Students receive a 15% discount with a valid student ID.')
  assert.match((await salon.preview('student discount unda?', turn)).answer, /15%/)
  assert.doesNotMatch((await customer('student discount unda?')).answer, /15%/)
  await publish(true)
  assert.match((await customer('student discount unda?')).answer, /15%/)
  await publish(false)
  assert.doesNotMatch((await customer('student discount unda?')).answer, /15%/)
})
