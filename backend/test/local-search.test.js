import assert from 'node:assert/strict'
import test from 'node:test'
import { answerFromPublishedShop, answerFromShop, noKnowledgeAnswer } from '../src/services/knowledgeSearch.js'

const published = publishedContent => ({ published: true, publishedContent })
const typed = 'We accept cash, UPI, debit cards and credit cards.'
const pdf = 'We accept cash, cards and UPI.'
const ask = (question, ...passages) => answerFromPublishedShop(question, [], passages.map(published))

test('payment shorthand and matching PDF and text policies return an original statement', async () => {
  for (const q of ['what r ur payment options?', 'How can I pay?', 'What forms of payment do you take?', 'Can I pay using UPI?', 'Can I use a card?']) {
    assert.equal(await ask(q, typed, pdf), typed)
    assert.equal(await ask(q, pdf), pdf)
  }
  assert.equal(await ask('How can I settle the bill?', typed, pdf), typed)
  assert.equal(await ask('What are your payment methods?', typed, 'We accept cash only.'), null)
  assert.equal(await ask('Can I pay using UPI?', typed, 'We do not accept UPI.'), null)
  assert.equal(await ask('Can I use a credit card?', 'We accept debit cards.'), null)
  assert.equal(await ask('Can I pay with Bitcoin?', typed), null)
  assert.equal(await ask('Can I use a card?', 'Students must show an ID card.'), null)
  const faq = { question: 'Which payment methods do you accept?', answer: 'Cash and cards.' }
  assert.equal(await answerFromPublishedShop('what r ur payment options?', [faq], [published(pdf)]), faq.answer)
})

test('hair spa needs evidence for the whole service in the correct shop', async () => {
  const q = 'do u offer hair spa?'
  const menu = 'Fringe trim ₹149\nHaircut ₹299\nTrial styling ₹499'
  const spa = 'Hair Spa ₹799'
  const faq = { question: 'Do you offer hair colouring?', answer: 'Yes, we offer hair colouring.' }
  assert.equal(await answerFromPublishedShop(q, [faq], [published(menu + '\nFoot Spa ₹399')]), null)
  assert.equal(await ask(q, menu + '\n' + spa), spa)
  assert.equal(await ask('Do u have a hairspa service?', spa), spa)
  assert.equal(await ask('How much does hair spa cost?', spa, 'Hair Spa ₹999'), null)
  assert.equal(await ask(q, menu), null)
  assert.equal(await answerFromPublishedShop(q, [{ question: 'Do you offer hair spa?', answer: 'By appointment.' }], [published(spa)]), 'By appointment.')
})

test('real offline embeddings retrieve a paraphrase with no shared topic words', async t => {
  t.mock.method(globalThis, 'fetch', () => { throw new Error('Unexpected network request') })
  const q = 'Will you ship it to my house?'
  const delivery = 'We deliver to your doorstep within 2 days.'
  const draft = 'We deliver to your doorstep within 5 days.'
  const source = { ...published(delivery), title: 'Private title', content: draft }
  assert.equal(await answerFromPublishedShop(q, [], [published(pdf), source]), delivery)
  assert.equal(await answerFromShop(q, { knowledgeSources: [source] }), 'Private title: ' + draft)
  assert.equal(await answerFromPublishedShop(q, [], [{ ...source, published: false }]), null)
  assert.equal(await ask(q, delivery, draft), null)
  assert.equal(await ask('Do you repair clocks?', delivery, pdf), null)
  assert.equal(await ask('Can I park overnight?', 'Free parking is available.'), null)
  assert.equal(globalThis.fetch.mock.calls.length, 0)
})

test('semantic FAQ selection uses the approved answer and declines unrelated questions', async () => {
  const faq = { question: 'Where are you located?', answer: '24 Park Street.' }
  assert.equal(await answerFromPublishedShop('What is the address of this business?', [faq]), faq.answer)
  assert.equal(await answerFromPublishedShop('What breed is my dog?', [faq]), null)
  assert.equal(await answerFromShop('do u offer hair spa?', { knowledgeSources: [{ title: 'Prices', content: 'Hair styling ₹500.' }] }), noKnowledgeAnswer)
})
