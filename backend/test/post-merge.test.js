import { validateTestUri } from './database.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { answerFromPublishedShop, answerFromShop, noKnowledgeAnswer } from '../src/services/knowledgeSearch.js'
import { mixedQuestion, mixedReply } from '../src/services/mixedChat.js'
import { emailConfiguration } from '../src/services/conversationEmail.js'
import { resolveCatalogueBudget } from '../src/services/catalogue.js'
import { shopWarnings } from '../src/services/shopWarnings.js'
import { createOwnerAgent } from '../src/services/ownerAgent.js'

test('test database fails closed for missing, malformed, app and inappropriate database URIs', () => {
  const app = 'mongodb://localhost:27017/dev'
  const valid = 'mongodb://127.0.0.1:27018/shopreply_test'
  for (const uri of [undefined, '', 'invalid', app, 'mongodb://127.0.0.1:27017/shopreply_test', 'mongodb://other/live']) {
    assert.throws(() => validateTestUri(uri, [app]))
  }
  assert.equal(validateTestUri(valid, [app]), valid)
})

test('sender format, origin, key shape and local test sender restrictions are checked without mail', () => {
  const env = { SHOPREPLY_PUBLIC_URL: 'http://127.0.0.1:5173', SHOPREPLY_EMAIL_SECRET: 'x'.repeat(32),
    SHOPREPLY_EMAIL_FROM: 'Shop <onboarding@resend.dev>', RESEND_API_KEY: 're_fictional_test' }
  assert.equal(emailConfiguration(env).testSender, true)
  assert.equal(emailConfiguration(env).ready, true)
  for (const change of [{ SHOPREPLY_EMAIL_FROM: 'not an address' }, { RESEND_API_KEY: 'invalid' },
    { SHOPREPLY_PUBLIC_URL: 'https://example.test' }, { SHOPREPLY_PUBLIC_URL: 'http://localhost/path' },
    { SHOPREPLY_EMAIL_FROM: 'fake@resend.dev' }, { SHOPREPLY_EMAIL_SECRET: 'short' }]) {
    assert.equal(emailConfiguration({ ...env, ...change }).ready, false)
  }
  assert.equal(emailConfiguration({ ...env, SHOPREPLY_EMAIL_FROM: 'Shop <hello@example.test>', SHOPREPLY_PUBLIC_URL: 'https://example.test' }).ready, true)
})

const published = publishedContent => ({ published: true, publishedContent, content: publishedContent })
const bad = { question: 'h take?', answer: 'Haircut ₹299' }
const qa = published('Q: How much is a haircut?\nA: A haircut costs ₹299.')
const menu = published('Kids haircut ₹199\nAdult haircut ₹499\nHair Spa ₹500')
const ask = async (raw, sources = [qa, menu], faqs = [bad]) => {
  const { question, language } = mixedQuestion(raw)
  const answer = await answerFromPublishedShop(question, faqs, sources)
  return mixedReply({ answer: answer || noKnowledgeAnswer }, language, question)
}

test('equivalent complete price facts are one answer across FAQs, saved Q&A, and menu lines', async () => {
  for (const raw of ['Haircut price?', 'How much is haircut?', 'How much is a haircut?', 'What is the price of a haircut?',
    'Haircut ki entha charge chestaru?', 'Haircut ka price kitna hai?', 'Haircut ధర ఎంత?', 'हेयरकट की कीमत कितनी है?']) {
    assert.match((await ask(raw)).answer, /₹299/)
    const { question } = mixedQuestion(raw)
    assert.match(await answerFromShop(question, { faqs: [bad], knowledgeSources: [qa, menu] }, assert.fail), /₹299/)
  }
  assert.equal((await ask('How much is a haircut?', [menu], [])).answer, noKnowledgeAnswer)
  assert.equal((await ask('Haircut price?', [], [{ question: 'Kids haircut price?', answer: 'Haircut ₹199' }])).answer, noKnowledgeAnswer)
  assert.match((await ask('Do you offer haircut?', [qa])).answer, /₹299/)
  assert.equal((await ask('Kids haircut price?')).answer, 'Kids haircut ₹199')
  assert.equal((await ask('Adult haircut price?')).answer, 'Adult haircut ₹499')
  assert.equal((await ask('Hair Spa price?')).answer, 'Hair Spa ₹500')
  assert.equal((await ask('Haircut price?', [qa, published('Haircut ₹399')])).answer, noKnowledgeAnswer)
  assert.equal((await ask('Haircut price?', [qa, published('Haircut from ₹299')])).answer, noKnowledgeAnswer)
  assert.equal((await ask('Haircut price?', [qa], [{question:'Haircut price?',answer:'Direct FAQ'}])).answer, 'Direct FAQ')
  assert.equal((await ask('Haircut price?', [qa], [{question:'Haircut price?',answer:'₹299'}, {question:'Haircut price?', answer:'₹599'}])).answer, noKnowledgeAnswer)
})

test('localized missing information and service lists use published text, without guessing a list from unrelated items', async () => {
  const sources = [published('Services: Trial lesson, Tuition and Coaching.')]
  for (const [q, expected, unknown, missing] of [
    ['What services do you offer?', /Services/, 'Parachute price?', /information yet/],
    ['Mee daggara em services unnayi?', /Maa services/, 'Parachute entha?', /samacharam/],
    ['Aap kya services offer karte ho?', /Hamari services/, 'Parachute ka price kitna hai?', /jaankari/],
    ['మీ దగ్గర ఏ సేవలు ఉన్నాయి?', /సేవలు/, 'Parachute ధర ఎంత?', /సమాచారం/],
    ['आप क्या सेवाएँ देते हैं?', /सेवाएँ/, 'Parachute की कीमत कितनी है?', /जानकारी/],
  ]) {
    const reply = await ask(q, sources, [])
    assert.match(reply.answer, expected)
    assert.match(reply.answer, /Trial lesson, Tuition and Coaching/)
    const result = await ask(unknown, sources, [])
    assert.match(result.answer, missing)
    if (unknown !== 'Parachute price?') assert.equal(result.unanswered, true)
  }
  assert.equal((await ask('What services do you offer?', [published('Shampoo ₹249')], [])).answer, noKnowledgeAnswer)
  assert.equal((await ask('What services do you offer?', [published('Services:\n- Voice lessons\n- Piano\n\nPrivate parking next door.')], [])).answer,
    'Services:\n- Voice lessons\n- Piano')
})

test('private agent keeps Hindi and Hinglish facts and fixes overly broad catalogue classifications', async () => {
  for (const [language, text, pattern] of [['hi', 'कीमत', /कीमत/], ['hi-Latn', 'ka price', /ka price/]]) {
    let calls = 0
    let filters
    let intent = 'both'
    const agent = createOwnerAgent({
      model: { withStructuredOutput(schema) { return { async invoke() {
        calls++
        return schema.parse({ intent, replyLanguage: language, appointmentRequested: false, knowledgeQuery: 'lesson price',
          catalogue: null, serviceChoice: 'single_service', serviceName: null, date: null, time: null })
      } } } },
      searchKnowledge: async query => ({ found: true, answer: query === 'services' ? 'Services: Lesson, Workshop.' : 'Lesson costs ₹299.' }),
      searchCatalogue: async args => { filters = args; return [] },
      checkAvailability: async () => ({ status: 'booked', serviceName: 'Lesson', slotStart: '2030-12-02T05:00:00.000Z', timezone: 'Asia/Kolkata' }),
    })
    const { answer } = await agent.invoke('Lesson ' + text + '? 10:30?')
    assert.match(answer, pattern)
    assert.match(answer, /Lesson.*₹299/)
    assert.match(answer, /10:30.*Asia\/Kolkata/)
    assert.match(answer, /पहले से बुक|pehle se booked/)
    assert.equal(calls, 1)
    intent = 'knowledge'
    await agent.invoke('500 se kam haircut')
    assert.deepEqual(filters, { query: 'haircut', type: null, budget: { amount: 500, comparison: 'under' } })
    intent = 'catalogue'
    assert.match((await agent.invoke('Aap kya services offer karte ho?')).answer, /Lesson, Workshop/)
  }
})

test('local and agent budget parsers agree on strict and inclusive wording', () => {
  for (const [input, comparison] of [['500 se kam services','under'], ['500 ke andar services','under'], ['500 tak services','up_to'], ['500 से कम सेवाएं','under'], ['500 तक सेवाएं','up_to']]) {
    const expected = { amount: 500, comparison }
    assert.deepEqual(resolveCatalogueBudget(input, null), expected)
    assert.deepEqual(resolveCatalogueBudget(mixedQuestion(input).question, null), expected)
  }
})

test('warnings distinguish equivalent prices, schedule conflicts and published sources', () => {
  const shop = { faqs: [bad], availabilityEnabled: true, weeklyWorkingHours: [{ dayOfWeek: 1, enabled: true, startTime: '10:00', endTime: '22:00' }] }
  const publishedData = { faqs: shop.faqs, sources: [qa, published('Open Monday to Saturday, 10 am to 7 pm.')] }
  const before = structuredClone(shop)
  const warnings = shopWarnings(shop, publishedData, [{ name: 'Haircut', pricePaise: 29900 }])
  assert.equal(warnings.length, 2)
  assert.match(warnings.join(' '), /incomplete/)
  assert.match(warnings.join(' '), /Monday/)
  assert.match(shopWarnings(shop, publishedData, [{ name: 'Haircut', pricePaise: 39900 }]).join(' '), /Different prices/)
  assert.deepEqual(shop, before)
})
