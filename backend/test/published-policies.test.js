import assert from 'node:assert/strict'
import test from 'node:test'
import { answerFromPublishedShop, answerFromShop, answerFromPublishedFaqs, findPublishedKnowledgeAnswer, noKnowledgeAnswer } from '../src/services/knowledgeSearch.js'

const hours = { question: 'What are your opening hours?', answer: 'We’re open Monday to Saturday, 10 am to 7 pm.' }
const payment = 'We accept cash, UPI, debit cards and credit cards.'
const pets = 'Pets are allowed inside the store.'
const closed = 'We are closed on Sundays and public holidays.'
const discount = 'Students receive a 10% discount with a valid ID card.'
const source = { published: true, publishedContent: [payment, pets, closed, discount].join('\n') }
const sunday = 'Are you open on Sunday?'
const dog = 'Can I bring my dog?'
const upi = 'Can I pay using UPI?'

function ask(question, faqs = [hours], sources = [source]) {
  const faq = answerFromPublishedFaqs(question, faqs)
  return faq !== noKnowledgeAnswer ? faq : findPublishedKnowledgeAnswer(question, sources)
}

test('specific questions return the relevant published sentence', () => {
  assert.equal(ask(dog), pets)
  assert.equal(ask(upi), payment)
  assert.equal(ask(sunday), closed)
  assert.equal(ask('Do you offer discounts?'), discount)
  assert.equal(ask('When do you open?'), hours.answer)
})

test('exact FAQs take priority and unpublished or unrelated sources cannot answer', () => {
  assert.equal(ask(dog, [{ question: dog, answer: 'Only service dogs.' }]), 'Only service dogs.')
  assert.equal(ask(sunday, [hours], [{ ...source, published: false }]), null)
  assert.equal(ask(upi, [], [{ published: true, publishedContent: 'UPI refunds take two days.' }]), null)
  assert.equal(ask(dog, [], [{ published: true, publishedContent: 'We sell pet supplies.' }]), null)
  assert.equal(ask(dog, [], [source, { published: true, publishedContent: 'Dogs are prohibited.' }]), null)
})

const location = { question: 'Where are you located?', answer: 'You can find us at 24 Park Street, Hyderabad.' }
const returns = 'Customers can return products within 7 days of purchase.'

test('greetings and thanks are conversational unless an exact FAQ overrides them', () => {
  assert.match(ask('   HI!  '), /Hi!/)
  assert.match(ask('Thank you'), /welcome/)
  assert.equal(ask('Hi', [{ question: 'hi', answer: 'Welcome to our shop!' }]), 'Welcome to our shop!')
  assert.equal(ask('Hi, do you repair clocks?'), null)
})

test('address and returns paraphrases select saved information only', () => {
  assert.equal(ask('Where is your shop?', [location]), location.answer)
  assert.equal(ask('Where is your shop?', [hours]), null)
  assert.equal(ask('What is your return policy?', [], [{published: true, publishedContent: returns}]), returns)
  assert.equal(ask(sunday, [{question: 'Are you closed on Sunday?', answer: 'Yes.'}]), closed)
  assert.equal(ask(upi, [], [{published: true, publishedContent: 'We do not accept UPI.'}]), 'We do not accept UPI.')
})

test('owner preview uses drafts while visitors see only published answers', async () => {
  const draft = 'Pets are not allowed.'
  const shop = { faqs: [location, hours], knowledgeSources: [{ ...source, content: draft, title: 'Policies' }] }
  const noModel = async () => { throw new Error('Unexpected model request') }
  assert.equal(await answerFromShop(dog, shop, noModel), 'Policies: ' + draft)
  assert.equal(await answerFromShop('Where is your shop?', shop, noModel), location.answer)
  assert.match(await answerFromShop('Hello!', shop, noModel), /Hi!/)
  assert.equal(ask(dog, shop.faqs, shop.knowledgeSources), pets)
})

test('paste multiple Q&A pairs in one source and use the published snapshot for visitors', async () => {
  const content = 'Q: Can I bring my dog?\nA: Dogs are welcome.\n\nQ: Do you sell gift cards?\nA: Ask at reception.'
  const source = { title: 'Policies', content, published: true, publishedContent: content.replace('Dogs are welcome.', 'Service animals only.') }
  assert.equal(await answerFromShop('Can I bring my dog?', { knowledgeSources: [source] }), 'Dogs are welcome.')
  assert.equal(await answerFromPublishedShop('Can I bring my dog?', [], [source]), 'Service animals only.')
  assert.equal(await answerFromPublishedShop('Do you sell gift cards?', [], [source]), 'Ask at reception.')
  assert.ok(!await answerFromPublishedShop('Do you sell gift cards?', [], [{ ...source, published: false }]))
})
