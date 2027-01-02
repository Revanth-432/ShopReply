import { loginOwner } from './ownerFixture.js'
import { testDatabaseUri } from './database.js'
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import request from 'supertest'
import mongoose from 'mongoose'
import app, { connectDatabase } from '../src/server.js'
import { answerWithMemory } from '../src/services/chatMemory.js'
import { mixedQuestion } from '../src/services/mixedChat.js'
import { answerFromPublishedShop } from '../src/services/knowledgeSearch.js'
import Shop from '../src/models/Shop.js'

const dbName = 'sr_locale_' + randomUUID().replaceAll('-', '')
const key = () => randomUUID().replaceAll('-', '')
let a, b
async function setup(second) {
  const client = request.agent(app)
  const headers = { 'X-CSRF-Token': (await client.get('/api/auth/csrf')).body.csrfToken }
  await loginOwner(client, headers, { email: key() + '@example.test', password: key() })
  const shopName = second ? 'Test B' : 'Test A'
  const faqs = [
    { question: 'What are your opening hours?', answer: second ? 'Open Monday to Friday, 9 am to 6 pm.' : 'Open Monday to Saturday, 10 am to 2 pm.' },
    { question: 'Where are you located?', answer: 'We are located at 1 Example Road.' },
    { question: 'What payment methods do you accept?', answer: 'We accept UPI.' },
  ]
  await client.put('/api/shop').set(headers).send({ shopName, faqs }).expect(200)
  const { body: { widget } } = await client.put('/api/widget').set(headers).send({
    enabled: true, faqIndexes: [0,1,2], timezone: 'Asia/Kolkata', appointmentRequestsEnabled: true,
    availabilityEnabled: true, availabilityServiceName: 'Haircut', availabilityStaffName: 'Demo Staff',
    weeklyWorkingHours: Array.from({ length: 7 }, (_, dayOfWeek) => ({
      dayOfWeek, enabled: dayOfWeek > 0 && (!second || dayOfWeek < 6),
      startTime: second ? '09:00' : '10:00', endTime: second ? '18:00' : '14:00',
    })),
  }).expect(200)
  const content = second ? 'No parking.' : 'Free parking is available behind the shop.'
  const { body: { source } } = await client.post('/api/knowledge-sources').set(headers).send({ title: 'Parking', content }).expect(201)
  await client.patch('/api/knowledge-sources/' + source.id + '/publication').set(headers).send({ published: true }).expect(200)
  const ids = []
  for (const [name, price] of [['Haircut',second?699:400],['Hair Spa',second?899:500],['Beard Trim',second?299:150],['Hair Colour',second?1499:999],['Shampoo',249]]) {
    if (second && name === 'Shampoo') continue
    const { body: { item } } = await client.post('/api/catalogue').set(headers).send({
      name, price: String(price), type: name === 'Shampoo' ? 'product' : 'service', description: 'Test item', customerVisible: true,
    }).expect(201)
    ids.push(item.id)
  }
  const shop = await Shop.findOne({ publicWidgetId: widget.publicWidgetId }).lean()
  const ask = async (question, chatId = key()) => (await answerWithMemory({
    shop, scope: 'widget:' + widget.publicWidgetId, question, chatId,
    knowledge: query => answerFromPublishedShop(query, faqs, shop.knowledgeSources),
  })).answer
  return { ask, client, headers, ids }
}

before(async () => {
  await connectDatabase(testDatabaseUri(), { dbName })
  a = await setup(false)
  b = await setup(true)
})
after(async () => {
  if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase()
  await mongoose.disconnect()
})

test('five language forms retain verified details and request clarification for ambiguous pronouns', async () => {
  const session = key()
  const cases = [
    ["What are your opening hours?", 'en', /Monday/],
    ["How much is a haircut?", 'en', /400/],
    ["How much is haircut?", 'en', /400/],
    ["Haircut price?", 'en', /400/],
    ["What is the price of a haircut?", 'en', /400/],
    ["Do you have parking?", 'en', /parking|పార్కింగ్|पार्किंग/i],
    ["Where can I park my vehicle?", 'en', /parking|పార్కింగ్|पार्किंग/i],
    ["What services do you offer?", 'en', /400/],
    ["Is UPI accepted?", 'en', /UPI/],
    ["Where are you located?", 'en', /Example Road/],
    ["Show services under 500.", 'en', /400/],
    ["Show services up to 500.", 'en', /400/],
    ["Can I book an appointment?", 'en', /Request an appointment/],
    ["Mee shop timings enti?", 'te-Latn', /Monday/],
    ["Parking unda?", 'te-Latn', /parking|పార్కింగ్|पार्किंग/i],
    ["Haircut entha?", 'te-Latn', /400/],
    ["Haircut ki entha charge chestaru?", 'te-Latn', /400/],
    ["Mee shop ekkada undi?", 'te-Latn', /Example Road/],
    ["UPI accept chestara?", 'te-Latn', /UPI/],
    ["Mee daggara em services unnayi?", 'te-Latn', /400/],
    ["500 lopu services unnaya?", 'te-Latn', /400/],
    ["500 varaku services unnaya?", 'te-Latn', /400/],
    ["Hair spa unda?", 'te-Latn', /500/],
    ["Dani price entha?", 'te-Latn', /500/],
    ["Repu appointment available unda?", 'te-Latn', /Request an appointment/],
    ["Naku appointment kavali.", 'te-Latn', /Request an appointment/],
    ["Inka emaina services unnaya?", 'te-Latn', /400/],
    ["Konchem thakkuva price lo unnaya?", 'te-Latn', /choose|which|item|enti|kaun|emiti|chahiye/i],
    ["మీ షాప్ ఎప్పుడు తెరుస్తారు?", 'te', /Monday/],
    ["హెయిర్ కట్ ధర ఎంత?", 'te', /400/],
    ["పార్కింగ్ సౌకర్యం ఉందా?", 'te', /parking|పార్కింగ్|पार्किंग/i],
    ["మీ దగ్గర ఏయే సేవలు ఉన్నాయి?", 'te', /400/],
    ["500 రూపాయల లోపు సేవలు ఉన్నాయా?", 'te', /400/],
    ["రేపు అపాయింట్మెంట్ దొరుకుతుందా?", 'te', /Request an appointment/],
    ["Aapki shop kab open hoti hai?", 'hi-Latn', /Monday/],
    ["Haircut ka price kitna hai?", 'hi-Latn', /400/],
    ["Aap kya services offer karte ho?", 'hi-Latn', /400/],
    ["Parking available hai kya?", 'hi-Latn', /parking|పార్కింగ్|पार्किंग/i],
    ["UPI accept karte ho?", 'hi-Latn', /UPI/],
    ["500 se kam services", 'hi-Latn', /400/],
    ["500 tak services", 'hi-Latn', /400/],
    ["500 ke andar services", 'hi-Latn', /400/],
    ["500 se kam haircut", 'hi-Latn', /400/],
    ["300 tak kya milega?", 'hi-Latn', /150/],
    ["Iska price kitna hai?", 'hi-Latn', /choose|which|item|enti|kaun|emiti|chahiye/i],
    ["Kya kal appointment available hai?", 'hi-Latn', /Request an appointment/],
    ["Mujhe appointment book karna hai.", 'hi-Latn', /Request an appointment/],
    ["आपकी दुकान कब खुलती है?", 'hi', /Monday/],
    ["हेयरकट की कीमत कितनी है?", 'hi', /400/],
    ["क्या पार्किंग उपलब्ध है?", 'hi', /parking|పార్కింగ్|पार्किंग/i],
    ["आप कौन-कौन सी सेवाएं देते हैं?", 'hi', /400/],
    ["क्या कल अपॉइंटमेंट मिल सकता है?", 'hi', /Request an appointment/],
  ]
  const failures = []
  for (const [index, [question, language, expected]] of cases.entries()) {
    assert.equal(mixedQuestion(question).language || 'en', language)
    if (!expected.test(await a.ask(question, session))) failures.push(index)
  }
  assert.deepEqual(failures, [])
  assert.match(await b.ask('Haircut price?', session), /699/)
  assert.match(await b.ask('Parking unda?', session), /No parking/i)
  assert.match(await a.ask('Haircut price? Reply in Hindi'), /कीमत|मिल/)
})

test('shop-local references, topic switch, explicit recall and refreshed sessions', async () => {
  const id = key()
  for (const [question, expected] of [
    ['How much is a haircut?', /400/], ['Tell me more about it.', /Haircut/],
    ['Is it under 500?', /400/], ['What about hair spa?', /Hair Spa/],
    ['How much is that?', /500/], ['Can I book it tomorrow?', /information yet/],
    ['What about parking?', /parking/i], ['What was the previous service?', /Hair Spa/],
  ]) assert.match(await a.ask(question, id), expected, question)
  assert.doesNotMatch(await b.ask('What was the previous service?', id), /Hair Spa/)
  assert.doesNotMatch(await a.ask('What was the previous service?'), /Hair Spa/)
})

test('INR ceilings use the same strict and inclusive comparisons in five languages', async () => {
  for (const n of [399,400,401,500]) {
    for (const phrase of ['services under '+n, n+' se kam services', n+' lopu services', n+' లోపు సేవలు', n+' से कम सेवाएं']) {
      assert.equal((await a.ask(phrase)).includes('₹400'), n > 400, phrase)
    }
    for (const phrase of ['services up to '+n, n+' tak services', n+' varaku services', n+' వరకు సేవలు', n+' तक सेवाएं']) {
      assert.equal((await a.ask(phrase)).includes('₹400'), n >= 400, phrase)
    }
  }
})

test('owner can save long Unicode drafts and only delete their own catalogue item with CSRF', async () => {
  const content = 'తెలుగు '.repeat(2500)
  const { body: { source } } = await a.client.post('/api/knowledge-sources').set(a.headers).send({ title: 'Draft', content }).expect(201)
  await a.client.patch('/api/knowledge-sources/' + source.id).set(a.headers).send({ title: 'Draft', content: 'हिंदी '.repeat(3000) }).expect(200)
  const path = '/api/catalogue/' + a.ids[0]
  await request(app).delete(path).expect(401)
  await a.client.delete(path).expect(403)
  await b.client.delete(path).set(b.headers).expect(404)
  assert.match(await a.ask('Haircut price?'), /400/)
  await a.client.delete(path).set(a.headers).expect(204)
  await a.client.delete(path).set(a.headers).expect(404)
  assert.doesNotMatch(await a.ask('Haircut price?'), /400/)
  assert.match(await b.ask('Haircut price?'), /699/)
})
