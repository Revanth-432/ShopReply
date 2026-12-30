import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { after, before, test } from 'node:test'
import { ChatGoogleGenerativeAI } from '@langchain/google-genai'
import mongoose from 'mongoose'
import request from 'supertest'
import app, { connectDatabase } from '../src/server.js'
import { answerFromPublishedShop, buildSemanticCandidates, noKnowledgeAnswer } from '../src/services/knowledgeSearch.js'
import { clearVectorMemory } from '../src/services/localSearch.js'
import { testDatabaseUri } from './database.js'

const name = 'sr_retrieval_' + randomUUID().replaceAll('-', '')
before(async () => {
  Object.assign(process.env, {
    SHOPREPLY_AGENT_ENABLED: 'true', SHOPREPLY_AGENT_GEMINI_API_KEY: 'test',
    SEMANTIC_MODEL_API_KEY: '', SHOPREPLY_WIDGET_PILOT_ENABLED: 'false',
  })
  await connectDatabase(testDatabaseUri(), { dbName: name })
})
after(async () => {
  if (mongoose.connection.name === name) await mongoose.connection.dropDatabase()
  await mongoose.disconnect()
})

const published = publishedContent => ({ published: true, publishedContent })
const menu = readFileSync(new URL('./fixtures/shopreply-sample-salon-menu.pdf', import.meta.url))
const date = new Date(Date.now() + 3 * 86400000).toISOString().slice(0,10)

async function shop(alias, service) {
  const client = request.agent(app)
  const csrf = { 'X-CSRF-Token': (await client.get('/api/auth/csrf')).body.csrfToken }
  await client.post('/api/auth/register').set(csrf).send({ email: randomUUID() + '@example.test', password: randomUUID() }).expect(201)
  const { body } = await client.put('/api/shop').set(csrf).send({
    shopName: alias, faqs: [{ question: 'What is your address?', answer: alias + ' Lane.' }, { question: 'Private code?', answer: 'Secret' }],
  }).expect(200)
  const widget = await client.put('/api/widget').set(csrf).send({
    enabled: true, faqIndexes: [0], callbackRequestsEnabled: true,
    timezone: 'Asia/Kolkata', appointmentRequestsEnabled: true, availabilityEnabled: true,
    availabilityStaffName: 'Test staff', availabilityServiceName: service,
    weeklyWorkingHours: Array.from({ length: 7 }, (_, dayOfWeek) => ({ dayOfWeek, enabled: true, startTime: '10:00', endTime: '13:00' })),
  }).expect(200)
  const url = '/api/public/widgets/' + widget.body.widget.publicWidgetId + '/chat'
  const chatId = randomBytes(16).toString('hex')
  const ask = async (question, surface = 'widget') => {
    const response = surface === 'widget'
      ? await request(app).post(url).send({ question, chatId }).expect(200)
      : await client.post('/api/chat/preview').set(csrf).send({ question, chatId, agentMode: surface === 'agent' }).expect(200)
    return response.body
  }
  const publish = (id, published = true) => client.patch('/api/knowledge-sources/' + id + '/publication').set(csrf).send({ published }).expect(200)
  const add = async content => {
    const source = await client.post('/api/knowledge-sources').set(csrf).send({ title: 'Test', content }).expect(201)
    await publish(source.body.source.id)
    return source.body.source.id
  }
  return { client, csrf, ask, publish, add, id: body.shop.id }
}

test('PDF price accuracy across widget, standard preview and agent, with separate approved evidence', async t => {
  t.mock.method(ChatGoogleGenerativeAI.prototype, 'withStructuredOutput', () => ({
    async invoke(messages) {
      return { intent:'knowledge', replyLanguage:'en', knowledgeQuery:JSON.parse(messages[1].content).question,
        catalogue:null, appointmentRequested:false, date:null, time:null, serviceName:null, serviceChoice:null }
    },
  }))
  const a = await shop('River', 'Fringe trim')
  const b = await shop('Bay', 'Trial lesson')
  const pdf = await a.client.post('/api/knowledge-sources/upload-pdf').set(a.csrf)
    .set('Content-Type','application/pdf').set('X-File-Name','test.pdf').send(menu).expect(201)
  const id = pdf.body.source.id
  const questions = ['How much is a fringe trim please?', 'How much do you charge for a fringe trim?',
    'Fringe trim entha?', 'Fringe trim ధర ఎంత?', 'Fringe trim की कीमत क्या है?', 'Fringe trim ka rate kitna hai?']
  assert.equal((await a.ask(questions[0])).answer, noKnowledgeAnswer)
  await a.publish(id)
  await b.add('Fringe trim ₹599')
  let hits = 0
  const failures = []
  for (const surface of ['widget','preview','agent']) {
    for (const [i,q] of questions.entries()) {
      const { answer } = await a.ask(q, surface)
      if (answer.includes('₹149') && !/₹299|₹499|₹599/.test(answer)) hits++
      else failures.push([surface, i])
    }
  }
  t.diagnostic('Correct saved prices: ' + hits + '/' + questions.length*3)
  assert.deepEqual(failures, [])
  assert.match((await b.ask(questions[0])).answer, /₹599/)
  assert.match((await a.ask('What are your services?')).answer, /Fringe trim.*Haircut.*Trial styling/)
  assert.equal((await a.ask('Private code?')).answer, noKnowledgeAnswer)
  assert.equal((await a.ask('How much is a premium fringe trim?')).answer, noKnowledgeAnswer)
  await a.client.patch('/api/knowledge-sources/'+id).set(a.csrf).send({ title:'Edited', content:'Fringe trim ₹799' }).expect(200)
  assert.match((await a.ask(questions[0])).answer, /₹149/)
  assert.match((await a.ask(questions[0],'preview')).answer, /₹799/)
  await a.publish(id,false)
  assert.equal((await a.ask(questions[0])).answer, noKnowledgeAnswer)
  assert.match((await b.ask(questions[0])).answer, /₹599/)
})

test('Mongo vectors are reused after memory reset, shop-scoped and ignored after unpublishing', async () => {
  const a = await shop('North', 'Parcel pickup')
  const b = await shop('South', 'Trial lesson')
  const delivery = 'We deliver to your doorstep within 2 days.'
  const q = 'Will you ship it to my house?'
  const content = Array.from({ length: 140 }, (_,i) => 'Notebook style ' + i + ' is blue.').join('\n') + '\n' + delivery
  const id = await a.add(content)
  assert.equal((await a.ask(q)).answer, delivery)
  const db = mongoose.connection.collection('passagevectors')
  const match = { shopId: new mongoose.Types.ObjectId(a.id), visibility:'published' }
  assert.ok(await db.countDocuments(match) > 128)
  clearVectorMemory()
  const trace = {}
  assert.equal(await answerFromPublishedShop(q, [], [published(content)], { shopId: a.id, trace }), delivery)
  assert.ok(trace.diskHits > 128)
  assert.equal((await b.ask(q)).answer, noKnowledgeAnswer)
  await a.publish(id,false)
  assert.equal((await a.ask(q)).answer, noKnowledgeAnswer)
  assert.ok(buildSemanticCandidates({ knowledgeSources:[{ title: 'Sheet', content }] }, 'deliver doorstep')
    .some(item => item.answer === delivery))
})

test('table evidence keeps amount, service qualifiers and duration together and rejects competing prices', async () => {
  const source = published('Service | Duration | Price (INR)\nTrial lesson | 30 minutes | 450\nPremium lesson | 45 minutes | 650')
  const q = 'How much do you charge for a trial lesson?'
  assert.equal(await answerFromPublishedShop(q, [], [source]), 'Trial lesson — ₹450 (30 minutes)')
  assert.equal(await answerFromPublishedShop(q, [], [source, published('Trial lesson ₹500')]), null)
  assert.equal(await answerFromPublishedShop(q, [], [published('Trial lesson\n₹450')]), 'Trial lesson — ₹450')
  assert.equal(await answerFromPublishedShop(q, [{question:q, answer:'Approved'}], [source]), 'Approved')
})

test('booking and handoff tools are read-only, and only offer the current shop’s service', async () => {
  const a = await shop('Brook', 'Trial lesson')
  const b = await shop('Beach', 'Consultation')
  const q = 'Book a trial lesson on ' + date + ' at 10:30'
  await a.add('Service | Duration | Price (INR)\nTrial lesson | 30 minutes | 450')
  for (const surface of ['widget','preview','agent']) {
    const mixed = await a.ask('Trial lesson entha? Repu 10:30 ki slot undha?', surface)
    assert.match(mixed.answer, /₹450/)
    assert.match(mixed.answer, /10:30.*Asia\/Kolkata.*Booking avvaledu/is)
    assert.equal(mixed.appointmentOffer, undefined)
    const result = await a.ask(q, surface)
    assert.equal(result.appointmentOffer?.service, 'Trial lesson')
    assert.equal(result.appointmentOffer?.time, '10:30')
    assert.match(result.answer, /available/i)
  }
  assert.equal((await b.ask(q)).appointmentOffer, undefined)
  assert.equal((await a.ask('Can I speak to a person?')).handoffOffered, true)
  assert.match((await a.ask('Book a trial lesson on ' + date + ' at 15:00')).answer, /outside/i)
  assert.deepEqual((await a.client.get('/api/appointment-requests').expect(200)).body.requests, [])
  assert.deepEqual((await a.client.get('/api/leads').expect(200)).body.leads, [])
})

test('evidence follow-ups use the current table and the private catalogue never leaks to visitors', async t => {
  const a = await shop('Green', 'Trial lesson')
  const id = await a.add('Service | Duration | Price (INR)\nTrial lesson | 30 minutes | 450')
  assert.match((await a.ask('How much do you charge for a trial lesson?')).answer, /₹450/)
  assert.match((await a.ask('How long does it take?')).answer, /30 minutes/)
  await a.publish(id, false)
  assert.equal((await a.ask('How long does it take?')).answer, noKnowledgeAnswer)
  const create = await a.client.post('/api/catalogue').set(a.csrf)
    .send({ name:'Internal package', type:'service', description:'Only for owners', price:'175' }).expect(201)
  await a.client.patch('/api/catalogue/' + create.body.item.id + '/publication').set(a.csrf)
    .send({ published:true, customerVisible:false }).expect(200)
  t.mock.method(ChatGoogleGenerativeAI.prototype, 'withStructuredOutput', () => { throw new Error('Unexpected model call') })
  const list = 'Show me the catalogue'
  assert.match((await a.ask(list, 'agent')).answer, /Internal package/)
  assert.doesNotMatch((await a.ask(list)).answer, /Internal package/)
  assert.doesNotMatch((await a.ask(list, 'preview')).answer, /Internal package/)
})
