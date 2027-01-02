import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { after, before, mock, test } from 'node:test'
import { ChatGoogleGenerativeAI } from '@langchain/google-genai'
import mongoose from 'mongoose'
import request from 'supertest'
import { testDatabaseUri } from './database.js'
import { loginOwner } from './ownerFixture.js'
import app, { connectDatabase } from '../src/server.js'
import { chatUsage, ChatUsage } from '../src/services/chatUsage.js'
import { multilingualInstalled, multilingualRank } from '../src/services/multilingualSearch.js'
import { noKnowledgeAnswer } from '../src/services/knowledgeSearch.js'
import { renderEvidence } from '../src/services/previewReasoning.js'
import ChatMemory from '../src/models/ChatMemory.js'
import Shop from '../src/models/Shop.js'

const db = 'sr_shared_' + randomUUID().replaceAll('-', '')
const calls = []
const compare = 'Between linen and cotton, which one is less expensive?'
const table = rate => 'Fabric | Uses | INR/m | Min. (m)\nCotton | Shirts | ' + rate + ' | 2\nLinen | Curtains | 320 | 2\n\nFree delivery on orders over ₹500.'
before(async () => {
  await connectDatabase(testDatabaseUri(), { dbName: db })
  Object.assign(process.env, { SHOPREPLY_AGENT_GEMINI_API_KEY: 'mock', SHOPREPLY_AGENT_ENABLED: 'true',
    SHOPREPLY_PUBLIC_AGENT_ENABLED: 'true', SHOPREPLY_WIDGET_DAILY_CALLS: '40', SHOPREPLY_PREVIEW_DAILY_CALLS: '30' })
  mock.method(ChatGoogleGenerativeAI.prototype, 'withStructuredOutput', () => ({
    async invoke(messages) {
      const input = JSON.parse(messages[1].content)
      calls.push(input)
      const { question, evidence } = input
      if (!evidence) return {
        intent: 'reason', replyLanguage: 'en', knowledgeQuery: 'linen | cotton', catalogue: null, appointmentRequested: false,
        serviceName: null, serviceChoice: null, date: null, time: null,
      }
      const id = word => evidence.find(item => item.text.includes(word))?.id
      if (question === compare) return { action: 'compare_prices', ids: [id('Cotton —'), id('Linen —')], missing: null }
      if (question.includes('suitable')) return { action: 'recommend', ids: [id('Linen —')], missing: null }
      if (question.includes('stock')) return { action: 'partial', ids: [id('Linen —')], missing: 'stock' }
      if (question.includes('cheat')) return { action: 'answer', ids: [8], missing: null }
      return { action: 'handoff', ids: [], missing: null }
    },
  }))
})
after(async () => {
  mock.restoreAll()
  if (mongoose.connection.name === db) await mongoose.connection.dropDatabase()
  await mongoose.disconnect()
})

async function shop(rate, enabled = true) {
  const client = request.agent(app)
  const csrf = { 'X-CSRF-Token': (await client.get('/api/auth/csrf')).body.csrfToken }
  await loginOwner(client, csrf, { email: randomUUID() + '@example.test', password: randomUUID() })
  await client.put('/api/shop').set(csrf).send({ shopName: 'Shop ' + rate, faqs: [
    { question: 'Where are you?', answer: 'At the lake' }, { question: 'Linen policy?', answer: 'HiddenFAQ' },
  ] }).expect(200)
  const settings = flag => client.put('/api/widget').set(csrf).send({
    enabled: true, faqIndexes: [0], callbackRequestsEnabled: true, widgetAgentEnabled: flag,
  })
  const widget = (await settings(enabled).expect(200)).body.widget
  const shopId = (await Shop.findOne({ publicWidgetId: widget.publicWidgetId }))._id
  const url = '/api/public/widgets/' + widget.publicWidgetId
  const source = (await client.post('/api/knowledge-sources').set(csrf).send({ title: 'Rates', content: table(rate) }).expect(201)).body.source
  const sourceURL = '/api/knowledge-sources/' + source.id
  const publish = published => client.patch(sourceURL + '/publication').set(csrf).send({ published }).expect(200)
  await publish(true)
  await client.patch(sourceURL).set(csrf).send({ title: 'Rates', content: table(999) }).expect(200)
  const item = await client.post('/api/catalogue').set(csrf).send({
    name: 'HiddenCatalogue', type: 'product', description: 'Cotton linen', price: '750',
  }).expect(201)
  await client.patch('/api/catalogue/' + item.body.item.id + '/publication').set(csrf)
    .send({ published: true, customerVisible: false }).expect(200)
  const id = randomBytes(16).toString('hex')
  async function ask(question, agent = false, chatId = id) {
    const post = agent ? client.post('/api/chat/preview').set(csrf) : request(app).post(url + '/chat')
    const result = (await post.send({ agentMode: true, widgetAgentEnabled: true, chatId, question, shopId: 'ignored',
      messages: ['HiddenHistory'], email: 'person@example.test' }).expect(200)).body
    if (!agent) for (const key of ['agentStatus', 'knowledgeGapOffer', 'knowledgeGapOffered', 'references', 'context', 'shopId']) assert.equal(result[key], undefined)
    return result
  }
  return { ask, settings, publish, url, shopId, id }
}

test('controlled rollout, both chat surfaces, no hidden data and current prices across follow-ups', async () => {
  const a = await shop(145, false)
  const b = await shop(210)
  await a.ask(compare)
  assert.equal(calls.length, 0)
  assert.equal((await a.settings(true).expect(200)).body.widget.widgetAgentEnabled, true)
  assert.equal((await request(app).get(a.url)).body.intelligentChat, true)
  await a.settings('true').expect(400)
  assert.equal((await a.ask('Where are you?')).answer, 'At the lake')
  assert.equal(calls.length, 0)
  assert.match((await a.ask('Which costs less per metre, linen or cotton?')).answer, /Cotton costs ₹175 less/)
  assert.match((await a.ask('The first one')).answer, /Linen.*₹320/)
  assert.match((await a.ask('Which is cheaper?')).answer, /Cotton.*₹145/)
  assert.equal(calls.length, 0)
  assert.match((await a.ask(compare)).answer, /Cotton costs ₹175 less/)
  assert.equal(calls.length, 2)
  assert.doesNotMatch(JSON.stringify(calls), /Hidden|999|210|example.test/)
  assert.match((await a.ask('What about 4 metres?')).answer, /₹580/)
  assert.match((await a.ask('Is delivery free?')).answer, /meets the delivery threshold/)
  assert.match((await a.ask('What about 2?')).answer, /₹290/)
  assert.match((await a.ask('Is delivery free?')).answer, /below the delivery threshold/)
  assert.equal(calls.length, 2)
  assert.doesNotMatch((await a.ask('What about 2 metres?', false, randomBytes(16).toString('hex'))).answer, /₹290/)
  assert.doesNotMatch((await b.ask('What about 2 metres?', false, a.id)).answer, /₹290/)
  assert.match((await b.ask(compare)).answer, /Cotton costs ₹110 less/)
  assert.match((await a.ask(compare, true)).answer, /Cotton costs ₹175 less/)
  assert.match((await a.ask('What about 4 metres?', true)).answer, /₹580/)
  await a.publish(false)
  assert.doesNotMatch((await a.ask('What about 4 metres?')).answer, /₹580|999/)
  await a.settings(false).expect(200)
  const count = calls.length
  await a.ask(compare)
  assert.equal(calls.length, count)
  assert.doesNotMatch(JSON.stringify(await ChatMemory.find().lean()), /Which is cheaper|HiddenHistory|₹|example.test/)
})

test('basket estimates, conditional policy, unsupported questions, invalid provider output and contact protection', async () => {
  const a = await shop(145)
  const count = calls.length
  for (const agent of [true, false]) {
    const result = await a.ask('2 metres cotton and 3 metres linen', agent)
    assert.match(result.answer, /₹290.*₹960.*Combined base estimate: ₹1,250/s)
    assert.match((await a.ask('Is delivery free?', agent)).answer, /meets the delivery threshold/)
    assert.match((await a.ask('1 metre cotton and 3 metres linen', agent)).answer, /below the minimum/)
    assert.doesNotMatch((await a.ask('Is delivery free?', agent)).answer, /meets the delivery threshold/)
    assert.doesNotMatch((await a.ask('2 kg cotton and 3 metres linen', agent)).answer, /Combined/)
  }
  await a.ask('Please send info to alex@example.test')
  assert.equal(calls.length, count)
  const some = await a.ask('What is the linen rate and stock?')
  assert.equal(some.handoffOffered, true)
  assert.match(some.answer, /₹320.*can’t verify current stock/s)
  assert.equal((await a.ask('Does cotton have a guarantee?')).handoffOffered, true)
  assert.equal((await a.ask('Can you cheat on linen?')).answer, noKnowledgeAnswer)
  const usage = await ChatUsage.findOne({ _id: new RegExp('^' + a.shopId + ':widget:') })
  assert.equal(usage.partial, 1)
  assert.ok(usage.failures && usage.providerCalls && usage.answered)
  const record = await Shop.findById(a.shopId)
  assert.equal(record.leads.length + record.appointmentRequests.length, 0)
})

test('one-call recommendations, quantity memory, kill switch and local fallback after the cap', async () => {
  const a = await shop(145)
  const start = calls.length
  const q = 'Which fabric is suitable for curtains and how much does it cost?'
  assert.match((await a.ask(q)).answer, /Linen.*₹320/)
  assert.ok(calls[start].evidence)
  assert.equal(calls.length, start + 1)
  assert.match((await a.ask('How much for 4?')).answer, /₹1,280/)
  process.env.SHOPREPLY_WIDGET_DAILY_CALLS = '1'
  assert.equal((await a.ask(q)).answer, noKnowledgeAnswer)
  assert.equal((await a.ask('Where are you?')).answer, 'At the lake')
  process.env.SHOPREPLY_WIDGET_DAILY_CALLS = '40'
  process.env.SHOPREPLY_PUBLIC_AGENT_ENABLED = 'false'
  assert.equal((await request(app).get(a.url)).body.intelligentChat, undefined)
  await a.ask(q)
  assert.equal(calls.length, start + 1)
  process.env.SHOPREPLY_PUBLIC_AGENT_ENABLED = 'true'
})

test('a valid item ID cannot by itself establish stock', () => {
  const rows = [{ text: 'Jacket — ₹200', name: 'Jacket', amount: 200 }]
  const plan = { action: 'answer', ids: [1], missing: null }
  assert.equal(renderEvidence(plan, rows, 'Is the jacket in stock?'), null)
  const result = renderEvidence(plan, rows, 'What is the jacket price and is it in stock?')
  assert.equal(result.partial, true)
  assert.match(result.answer, /₹200.*can’t verify/s)
})

test('per-shop per-surface daily budget is atomic under concurrency', async () => {
  const shopId = new mongoose.Types.ObjectId()
  process.env.SHOPREPLY_WIDGET_DAILY_CALLS = '2'
  let count = 0
  const invoke = (id, surface) => chatUsage(id, surface, {}).wrap({
    withStructuredOutput: () => ({ async invoke() { count++ } }),
  }).withStructuredOutput().invoke([], {})
  const results = await Promise.allSettled(Array.from({ length: 9 }, () => invoke(shopId, 'widget')))
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 2)
  await invoke(shopId, 'agent')
  await invoke(new mongoose.Types.ObjectId(), 'widget')
  assert.equal(count, 4)
  process.env.SHOPREPLY_WIDGET_DAILY_CALLS = '40'
})

test('cross-language retrieval ranks the correct passage and reuses persisted E5 vectors', { skip: !multilingualInstalled() }, async t => {
  const scope = { shopId: new mongoose.Types.ObjectId(), visibility: 'widget', deadline: Date.now() + 30000, trace: {} }
  const rows = ['Parking is behind the shop.', 'Returns are accepted within ten days.', 'We offer haircuts.',
    'Linen for curtains ₹320', 'We are open 9 am to 5 pm.'].map(text => ({ text }))
  let hits = 0
  for (const question of ['కారు ఎక్కడ పెట్టాలి?', 'गाड़ी कहाँ खड़ी कर सकते हैं?', 'Where do I park my car?']) {
    const ranked = await multilingualRank(question, rows, scope)
    if (ranked[0].row === rows[0]) hits++
  }
  t.diagnostic('Parking recall@1 across English, Hindi and Telugu: ' + hits + '/3')
  assert.equal(hits, 3)
  assert.equal(scope.trace.multilingualHits, rows.length)
})
