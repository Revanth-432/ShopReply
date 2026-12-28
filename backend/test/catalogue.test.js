import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, mock, test } from 'node:test'
import { ChatGoogleGenerativeAI } from '@langchain/google-genai'
import mongoose from 'mongoose'
import request from 'supertest'
import CatalogueItem from '../src/models/CatalogueItem.js'
import app, { connectDatabase } from '../src/server.js'
import { resolveCatalogueBudget } from '../src/services/catalogue.js'

const databaseName = `sr_catalogue_${randomUUID().replaceAll('-', '')}`
const question = 'What services can I get under ₹500?'
const previousAgentEnv = {
  SHOPREPLY_AGENT_ENABLED: process.env.SHOPREPLY_AGENT_ENABLED,
  SHOPREPLY_AGENT_GEMINI_API_KEY: process.env.SHOPREPLY_AGENT_GEMINI_API_KEY,
}

before(async () => {
  const uri = process.env.SHOPREPLY_TEST_MONGODB_URI || process.env.MONGODB_URI
  assert.ok(uri, 'Set SHOPREPLY_TEST_MONGODB_URI or configure MONGODB_URI for the isolated catalogue test')
  await connectDatabase(uri, { dbName: databaseName })
  process.env.SHOPREPLY_AGENT_ENABLED = 'true'
  process.env.SHOPREPLY_AGENT_GEMINI_API_KEY = 'fictional-test-key'
  mock.method(ChatGoogleGenerativeAI.prototype, 'withStructuredOutput', (schema) => ({
    async invoke(messages) {
      const { question: input } = JSON.parse(messages[1].content)
      return schema.parse({
        intent: 'catalogue', replyLanguage: input.includes('lopu') ? 'te-Latn' : 'en',
        // The server must narrow even an overly broad classification.
        catalogue: { query: input.includes('brush') ? 'brush' : null, type: null, budget: { amount: 1000, comparison: 'up_to' } },
        appointmentRequested: false, knowledgeQuery: null, serviceChoice: null, serviceName: null, date: null, time: null,
      })
    },
  }))
})

after(async () => {
  mock.restoreAll()
  for (const [key, value] of Object.entries(previousAgentEnv)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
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
    client,
    async add(item) { return (await client.post('/api/catalogue').set('X-CSRF-Token', csrf).send(item).expect(201)).body.item },
    edit: (id, item) => client.patch(`/api/catalogue/${id}`).set('X-CSRF-Token', csrf).send(item),
    publish: (id, published) => client.patch(`/api/catalogue/${id}/publication`).set('X-CSRF-Token', csrf).send({ published }),
    async list() { return (await client.get('/api/catalogue').expect(200)).body.items },
    async preview(text) {
      return (await client.post('/api/chat/preview').set('X-CSRF-Token', csrf).send({ question: text, agentMode: true }).expect(200)).body
    },
  }
}

const service = (name, price) => ({ type: 'service', name, price, description: 'Fictional catalogue service' })
const product = (name, price) => ({ type: 'product', name, price, description: 'Fictional catalogue product' })
const rows = (answer) => answer.split('\n').filter((line) => line.startsWith('• '))

test('owners manage only their own catalogue and private preview applies publication, type, and budget without writes', async () => {
  const studio = await owner('fictional-studio')
  const other = await owner('fictional-other')
  const haircut = await studio.add(service('Haircut', '400'))
  const styling = await studio.add(service('Styling session', '650'))
  const draft = await studio.add(service('Unpublished trim', '300'))
  const otherService = await other.add(service('Trial lesson', '350'))
  assert.equal(haircut.published, false)
  assert.equal(draft.published, false)

  await studio.publish(haircut.id, true).expect(200)
  await studio.publish(styling.id, true).expect(200)
  await other.publish(otherService.id, true).expect(200)
  const boundary = await studio.add(service('Exact budget service', '500'))
  const brush = await studio.add(product('Brush', '200.50'))
  await studio.publish(boundary.id, true).expect(200)
  await studio.publish(brush.id, true).expect(200)

  await other.edit(haircut.id, service('Wrong shop edit', '1')).expect(404)
  await other.publish(haircut.id, false).expect(404)
  await request(app).get('/api/catalogue').expect(401)
  await studio.client.patch(`/api/catalogue/${haircut.id}/publication`).send({ published: false }).expect(403)
  await studio.edit(haircut.id, service('Haircut', '-50')).expect(400)
  assert.deepEqual((await other.list()).map(({ name }) => name), ['Trial lesson'])

  const snapshot = await CatalogueItem.find().sort({ _id: 1 }).lean()
  const result = await studio.preview(question)
  assert.equal(result.agentStatus, 'used')
  assert.deepEqual(rows(result.answer), ['• Haircut — ₹400'])
  assert.equal(result.appointmentOffer, undefined)
  assert.deepEqual(rows((await other.preview(question)).answer), ['• Trial lesson — ₹350'])
  assert.deepEqual(rows((await studio.preview('What services can I get up to ₹500?')).answer), ['• Haircut — ₹400', '• Exact budget service — ₹500'])
  assert.deepEqual(rows((await studio.preview('What brush products do you recommend?')).answer), ['• Brush — ₹200.50'])
  const roman = await studio.preview('₹500 lopu services em unnayi?')
  assert.equal(roman.replyLanguage, 'te-Latn')
  assert.deepEqual(rows(roman.answer), ['• Haircut — ₹400'])
  assert.deepEqual(await CatalogueItem.find().sort({ _id: 1 }).lean(), snapshot)

  await studio.publish(haircut.id, false).expect(200)
  assert.match((await studio.preview(question)).answer, /couldn’t find any matching items/u)
  const edited = await studio.edit(haircut.id, service('Haircut and wash', '450.50')).expect(200)
  assert.equal(edited.body.item.published, false)
  assert.equal(edited.body.item.pricePaise, 45050)
  assert.equal((await studio.list()).find(({ id }) => id === haircut.id).name, 'Haircut and wash')

  await studio.publish(haircut.id, true).expect(200)
  for (const [name, price] of [['Budget Service A', '325'], ['Budget Service B', '320'], ['Budget Service C', '330']]) {
    const item = await studio.add(service(name, price))
    await studio.publish(item.id, true).expect(200)
  }
  assert.deepEqual(rows((await studio.preview(question)).answer), ['• Budget Service B — ₹320', '• Budget Service A — ₹325', '• Budget Service C — ₹330'])
})

test('explicit caps preserve strict and inclusive limits, including decimal and Telugu wording', () => {
  assert.deepEqual(resolveCatalogueBudget('services under ₹500.50.', null), { amount: 500.5, comparison: 'under' })
  assert.deepEqual(resolveCatalogueBudget('Up to INR 1,500. What can I get?', null), { amount: 1500, comparison: 'up_to' })
  assert.deepEqual(resolveCatalogueBudget('₹500 లోపు ఏ సేవలు ఉన్నాయి?', null), { amount: 500, comparison: 'under' })
  assert.deepEqual(resolveCatalogueBudget('₹500 budget for a service', null), { amount: 500, comparison: 'up_to' })
})

test('public catalogue and standard preview respect the shop, visibility, type, price and live edits', async () => {
  const salon = await owner('catalogue-salon')
  const other = await owner('catalogue-other')
  const csrf = (await salon.client.get('/api/auth/csrf')).body.csrfToken
  const headers = { 'X-CSRF-Token': csrf }
  const widget = (await salon.client.get('/api/widget').expect(200)).body.widget.publicWidgetId
  await salon.client.put('/api/shop').set(headers).send({
    shopName: 'Studio', faqs: [{ question: 'Can I return products?', answer: 'Returns within 7 days.' }],
  }).expect(200)
  const ask = async question => (await request(app).post('/api/public/widgets/' + widget + '/chat').send({ question }).expect(200)).body
  const show = (id, customerVisible) => salon.client.patch('/api/catalogue/' + id + '/publication')
    .set(headers).send({ published: true, customerVisible })
  await salon.client.put('/api/widget').set(headers).send({ enabled: true, faqIndexes: [0] }).expect(200)

  await salon.add(service('Draft trim', '10'))
  await other.add({ ...service('Other shop', '20'), customerVisible: true })
  const privateItem = await salon.add(service('Private haircut', '45'))
  await salon.publish(privateItem.id, true).expect(200)
  const spa = await salon.add({ ...service('Hair Spa', '500'), customerVisible: true })
  const brush = await salon.add(product('Bamboo Brush', '200.50'))
  await show(brush.id, true).expect(200)
  const catalogue = await ask('show me the catalogue')
  assert.deepEqual(catalogue.catalogue.items, [
    { name: 'Bamboo Brush', type: 'product', description: 'Fictional catalogue product', price: '₹200.50' },
    { name: 'Hair Spa', type: 'service', description: 'Fictional catalogue service', price: '₹500' },
  ])
  assert.deepEqual((await ask('Can I see your full menu with prices?')).catalogue, catalogue.catalogue)
  const preview = await salon.client.post('/api/chat/preview').set(headers).send({ question: 'price list' }).expect(200)
  assert.deepEqual(preview.body.catalogue, catalogue.catalogue)
  for (const question of ['what services do u offer?', 'what kinds of services are offered?', 'do u offer hair spa?', 'price of hairspa', 'services up to ₹500']) {
    assert.deepEqual((await ask(question)).catalogue.items.map(item => item.name), ['Hair Spa'])
  }
  for (const question of ['products', 'how much is the brush?', 'items under 500']) {
    assert.deepEqual((await ask(question)).catalogue.items.map(item => item.name), ['Bamboo Brush'])
  }
  assert.match((await ask('services under 500')).answer, /budget/)
  assert.equal((await ask('Can I return products?')).answer, 'Returns within 7 days.')
  assert.equal((await ask('do you offer hair colour?')).catalogue, undefined)
  await salon.edit(spa.id, service('Hair Spa', '375')).expect(200)
  assert.match((await ask('hair spa')).answer, /₹375/)
  await show(spa.id, false).expect(200)
  assert.doesNotMatch((await ask('catalog')).answer, /Hair Spa/)
  await salon.publish(brush.id, false).expect(200)
  assert.equal((await ask('services and products')).catalogue, undefined)
})
