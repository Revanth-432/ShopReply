import test from 'node:test'
import assert from 'node:assert/strict'
import { mixedQuestion, mixedReply } from '../src/services/mixedChat.js'
import { answerFromPublishedShop } from '../src/services/knowledgeSearch.js'

const hours = 'What are your opening hours?'
const faqs = [
  { question: hours, answer: 'We’re open Monday to Saturday, 10 am to 7 pm.' },
  { question: 'Where are you located?', answer: 'You can find us at 24 Park Street, Hyderabad.' },
  { question: 'What payment methods do you accept?', answer: 'We accept UPI, cash and debit cards.' },
]

async function ask(text, sources = []) {
  const { question, language } = mixedQuestion(text)
  const answer = await answerFromPublishedShop(question, faqs, sources)
  return mixedReply({ answer }, language).answer
}

test('Roman Telugu and Hinglish use real shop hours and preserve exceptions', async () => {
  for (const q of ['mi store eppudu open?', 'Mee shop epudu open chestaru?', 'mee shop timings enti?', 'store eppudu close avthundi?']) {
    assert.equal(await ask(q), 'Maa store Monday nunchi Saturday varaku, 10 am nunchi 7 pm varaku open untundi.')
  }
  assert.equal(await ask('aapki dukaan kab khulti hai?'), 'Hamari dukaan Monday se Saturday tak, 10 am se 7 pm tak khuli rehti hai.')
  assert.equal(await ask(hours), faqs[0].answer)
  assert.equal(mixedReply({ answer: 'Open daily from 8:30 am to 9 pm.' }, 'te-Latn').answer, 'Maa store roju 8:30 am nunchi 9 pm varaku open untundi.')
  const answer = 'We’re open Monday to Saturday, 10 am to 7 pm. Closed on holidays.'
  assert.equal(mixedReply({ answer }, 'te-Latn').answer, answer)
  assert.equal(await ask('Sunday kuda open untara?'), null)
  assert.equal(await ask('Sunday open aa?', [{ published: true, publishedContent: 'Q: Are you open on Sundays?\nA: We are closed on Sundays.' }]), 'Sunday maa store closed untundi.')
})

test('payment, address, parking and specific services', async () => {
  assert.equal(await ask('mee shop ekkada undi?'), 'Maa address 24 Park Street, Hyderabad.')
  assert.equal(await ask('UPI tiskuntara?'), 'Memu UPI, cash and debit cards accept chestam.')
  assert.equal(await ask('UPI chalega?'), 'Hum UPI, cash and debit cards accept karte hain.')
  assert.equal(await ask('parking unda?', [{ published: true, publishedContent: 'Free customer parking is available behind the shop.' }]), 'Shop venakala free customer parking undi.')
  assert.equal(mixedQuestion('hair spa unda?').question, 'Do you offer hair spa?')
  assert.equal(mixedQuestion('kids hair spa ki entha charge chestaru?').question, 'How much is kids hair spa?')
  assert.equal(mixedQuestion('entha sepu paduthundi?').question, 'How long does it take?')
  assert.equal(mixedQuestion('aap kya services offer karte ho?').question, 'services')
})

test('ordinary English, negations and unrecognized details are preserved', () => {
  for (const question of ['Do you offer hair spa?', 'When do you open?', 'Does the MI phone come with a case?', 'Hair spa ledu?', 'UPI nahi chalega?']) {
    assert.deepEqual(mixedQuestion(question), { question })
  }
  assert.match(mixedQuestion('mee shop holiday timings enti?').question, /holiday/)
  const answer = 'We accept UPI only for orders under ₹500.'
  assert.equal(mixedReply({ answer }, 'hi-Latn').answer, answer)
})
