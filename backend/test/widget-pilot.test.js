import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { test } from 'node:test'
import mongoose from 'mongoose'
import request from 'supertest'
import app, { connectDatabase } from '../src/server.js'
import Shop from '../src/models/Shop.js'
import { noKnowledgeAnswer } from '../src/services/knowledgeSearch.js'

test('install-test pilot selects only published passages for one fictional widget', async t => {
  const uri = process.env.SHOPREPLY_TEST_MONGODB_URI
  assert.ok(uri, 'Set SHOPREPLY_TEST_MONGODB_URI to an isolated test instance')
  const dbName = 'sr_pilot_' + randomBytes(12).toString('hex')
  await connectDatabase(uri, { dbName })
  t.after(async () => {
    if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  })
  const a = randomBytes(16).toString('hex')
  const b = randomBytes(16).toString('hex')
  const car = 'Is there somewhere to leave my car?'
  const dog = 'Can I bring my dog?'
  const bikes = 'Do you rent bicycles?'
  const faq = { question: dog, answer: 'Please check our pet policy.' }
  const passage = 'Complimentary parking is behind the building.'
  const key = createHash('sha256').update(['0', dog, faq.answer].join('\0')).digest('hex')
  for (const id of [a,b]) {
    await Shop.create({
      key: id, shopName: 'Fictional ' + id, publicWidgetId: id, widgetEnabled: true, callbackRequestsEnabled: true,
      faqs: [faq, {question: car, answer: 'Unpublished FAQ'}], publishedFaqKeys: [key],
      knowledgeSources: [
        { title: 'Private', content: 'Private details' },
        { title: 'Draft title', content: 'Unpublished edit', published: true,
          publishedContent: id === a ? passage + '\nPets are welcome.' : 'Another business.' },
      ],
    })
  }
  const before = await Shop.find().lean()
  const calls = []
  let output = '{"id":"p1"}'
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    calls.push(JSON.parse(options.body))
    if (output === 'stall') return new Promise(() => {})
    return Response.json({ candidates: [{ index: 0, finishReason: 'STOP', content: { role: 'model', parts: [{ text: output }] } }] })
  })
  Object.assign(process.env, {
    SHOPREPLY_WIDGET_PILOT_ID: a, SHOPREPLY_WIDGET_PILOT_ENABLED: 'false',
    SHOPREPLY_AGENT_TIMEOUT_MS: '500', SHOPREPLY_AGENT_GEMINI_API_KEY: 'fake-test-key',
    SHOPREPLY_AGENT_MODEL: 'gemini-2.5-flash',
  })
  const chat = async (question, id = a, installTest = true) => {
    const res = await request(app).post('/api/public/widgets/'+id+'/chat').send({ question, installTest }).expect(200)
    assert.deepEqual(Object.keys(res.body).sort(), ['answer','shopName'])
    return res.body.answer
  }
  assert.equal(await chat(car), noKnowledgeAnswer)
  process.env.SHOPREPLY_WIDGET_PILOT_ENABLED = 'true'
  assert.equal(await chat(car, b), noKnowledgeAnswer)
  assert.equal(await chat(car, a, false), noKnowledgeAnswer)
  assert.equal(await chat(car+' My number is 5550100100'), noKnowledgeAnswer)
  assert.equal(await chat(dog), faq.answer)
  assert.equal(await chat('Dog policy?'), faq.answer)
  assert.equal(await chat('Parking?'), passage)
  assert.equal(calls.length, 0)
  assert.equal(await chat(car), passage)
  assert.equal(calls.length, 1)
  assert.deepEqual(JSON.parse(calls[0].contents.at(-1).parts[0].text), {
    question: car, passages: [{id:'p1',text:passage}, {id:'p2',text:'Pets are welcome.'}],
  })
  assert.ok(!calls[0].tools?.length)
  assert.doesNotMatch(JSON.stringify(calls), /Unpublished|Private details|Draft title|Another business|5550100100/)
  for (output of ['{"id":null}', '{"id":"p99"}', '{"id":"p1","answer":"invented"}', '{"id":"p1"', 'stall']) {
    assert.equal(await chat(bikes), noKnowledgeAnswer)
  }
  assert.equal(calls.length, 6)
  output = '{"id":"p1"}'
  assert.equal(await chat(car), noKnowledgeAnswer)
  assert.equal(calls.length, 6)
  assert.deepEqual(await Shop.find().lean(), before)
})
