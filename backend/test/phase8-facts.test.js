import test from 'node:test'
import assert from 'node:assert/strict'
import { businessTurn, combinedFacts, statedUse, suggestRate } from '../src/services/businessReasoning.js'
import { answerFromPublishedShop } from '../src/services/knowledgeSearch.js'
import { mixedReply } from '../src/services/mixedChat.js'
import { EvidencePlan, renderEvidence } from '../src/services/previewReasoning.js'
import { priceSubject } from '../src/services/businessFacts.js'
import { createOwnerAgent } from '../src/services/ownerAgent.js'

test('quantitative FAQ selection skips classification and retries only transient failures', async () => {
  const row = { question:'Is there a warranty?', answer:'Coverage lasts six months.' }
  const invoke = async status => {
    let attempts = 0
    const agent = createOwnerAgent({
      trace:{}, timezone:'UTC', getEvidence:async () => [{ ...row, text:row.question + ' ' + row.answer }],
      model:{ withStructuredOutput(schema) {
        assert.equal(schema, EvidencePlan)
        return { async invoke() {
          if (++attempts === 1) throw Object.assign(new Error(), { status })
          return { action:'answer', ids:[1], missing:null }
        } }
      } },
    })
    return agent.invoke('How long am I covered for?')
  }
  assert.equal((await invoke(503)).answer, row.answer)
  await assert.rejects(invoke(429))
})

test('a fee waiver is a policy, and a related warranty cannot imply an unsupported benefit', () => {
  assert.equal(priceSubject('When can I enter without a fee?'), null)
  assert.equal(priceSubject('Entry fee?'), 'entry')
  const question = 'Do you offer free lifetime replacement?'
  const select = (...texts) => renderEvidence({ action:'answer', ids:texts.map((_,i) => i + 1), missing:null },
    texts.map(text => ({ text })), question)
  assert.equal(select('Repair warranty lasts 90 days.'), null)
  assert.equal(select('Free shipping.', 'Lifetime replacement for a fee.'), null)
  assert.ok(select('Complimentary lifetime replacements for manufacturing faults.'))
})

const source = publishedContent => ({ published:true, publishedContent })
const hourly = source('Service | Uses | INR/hour | Min. (hour)\nEditing | Essays | 350 | 2\nTutoring | Maths | 650 | 1')
const daily = source('Item | Uses | INR/day\nCanoe | Fishing | 210\nKayak | Paddling | 350')
const getItems = async () => []

test('time-based rates preserve minimums, follow-ups, units and totals', async () => {
  const ask = (question, memory) => businessTurn({ question, memory, faqs:[], sources:[hourly,daily], getItems })
  assert.match((await ask('One hour Editing price')).answer, /₹350.*below the minimum/s)
  const comparison = await ask('Which costs less per day, Canoe or Kayak?')
  assert.match(comparison.answer, /Canoe costs ₹140 less per day/)
  assert.match((await ask('And 3 days?', comparison.context)).answer, /₹630/)
  assert.match((await ask('2 hours Editing and 3 days Kayak')).answer, /₹1,750/)
  assert.doesNotMatch((await ask('Which costs less per metre, Canoe or Kayak?')).answer, /₹/)
  assert.equal(await answerFromPublishedShop('Kayak price per hour', [], [daily]), null)
})

test('suggest a unique close spelling, never drop a qualifier or infer a private price', async () => {
  const suggest = (query, ...sources) => suggestRate(query, sources, getItems)
  assert.match(await suggest('Cano price', daily), /Did you mean Canoe\?.*₹210/s)
  assert.match(await suggest('Editnig price', hourly), /Editing.*₹350/s)
  assert.equal(await suggest('Premium Editing price', hourly), null)
  assert.equal(await suggest('Editng price per day', hourly), null)
  assert.equal(await suggest('Editng price', { ...hourly, published:false }), null)
  assert.equal(await suggest('Editng price', hourly, source('Service | INR/hour\nEditing | 900')), null)
  assert.equal(await suggest('Cano price', daily,source('Item | INR/day\nCanon | 920')), null)
})

test('one explicit use and two independent questions can be verified without guessing', () => {
  const q = 'Which option is suitable for fishing and what is its price?'
  assert.match(statedUse(q, [daily]), /Canoe.*₹210 per day/)
  assert.equal(statedUse(q, [daily, source('Item | Uses | INR/day\nBoat | Fishing | 600')]), null)
  assert.equal(statedUse('Which is suitable for fishing under ₹100?', [daily]), null)
  const faqs = [{question:'Where is pickup?', answer:'Gate seven.'}]
  const sources = [source('Entry requires a ticket.')]
  assert.equal(combinedFacts('Where is pickup and what is required for entry?', faqs, sources), 'Gate seven.\nEntry requires a ticket.')
  assert.equal(combinedFacts('Where is pickup and what is required for entry?', faqs, []), null)
  assert.equal(combinedFacts('Where is pickup and is it in stock?', faqs, sources), null)
})

test('translated rates preserve the saved price, unit, product name and caveat', () => {
  for (const [language, unit] of [['hi','घंटा'],['te','గంట'],['te-Latn','hour'],['hi-Latn','hour']]) {
    const result = mixedReply({ answer:'Editing — ₹350 per hour\nBefore tax.' }, language)
    assert.ok(result.answer.includes(unit))
    assert.match(result.answer, /Editing.*₹350.*Before tax\./s)
  }
})
