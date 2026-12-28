import assert from 'node:assert/strict'
import { test } from 'node:test'
import { answerFromPublishedFaqs, answerFromShop, buildSemanticCandidates, findPublishedKnowledgeAnswer, noKnowledgeAnswer, semanticAnswer } from '../src/services/knowledgeSearch.js'

const homeDeliveryShop = {
  faqs: [{ question: 'Do you offer home delivery?', answer: 'Yes, home delivery is available across the city.' }],
  knowledgeSources: [],
}

test('public FAQ matching preserves exact and topic variants and falls back for generic or unrelated overlap', () => {
  const faqs = homeDeliveryShop.faqs
  const expected = 'Yes, home delivery is available across the city.'
  assert.equal(answerFromPublishedFaqs('Do you offer home delivery?', faqs), expected)
  assert.equal(answerFromPublishedFaqs('Is home delivery available?', faqs), expected)
  assert.equal(answerFromPublishedFaqs('Do you offer dog grooming?', faqs), noKnowledgeAnswer)
  assert.equal(answerFromPublishedFaqs('Tell me about unrelated accounting software', faqs), noKnowledgeAnswer)
})

test('parking paraphrases match locally without treating a vehicle or a park alone as evidence', async () => {
  const passage = 'Free parking is available behind the building.'
  const source = { title: 'Parking', content: 'Parking has moved.', published: true, publishedContent: passage }
  for (const query of ['Car parking', 'Car parking facility', 'Where can I park?', 'Where can I park my vehicle?', 'Is there parking for my car?']) {
    assert.equal(findPublishedKnowledgeAnswer(query, [source]), passage)
    assert.equal(findPublishedKnowledgeAnswer(query, [{ ...source, published: false }]), null)
    assert.equal(findPublishedKnowledgeAnswer(query, [{ ...source, publishedContent: 'Vehicle repairs available.' }]), null)
  }
  for (const query of ['Can I park my vehicle overnight?', 'Can you repair my car?', 'Where is the nearest park?']) {
    assert.equal(findPublishedKnowledgeAnswer(query, [source]), null)
  }
  assert.equal(findPublishedKnowledgeAnswer('Car parking', [
    source, { published: true, publishedContent: 'Parking is across the street.' },
  ]), null)
  const shop = { knowledgeSources: [{ ...source, content: passage }] }
  assert.equal(await answerFromShop('Where can I park my vehicle?', shop, async () => null), 'Parking: ' + passage)
})

test('equivalent parking directions from a typed source and a PDF agree without hiding conflicts', () => {
  const typed = 'We provide free parking behind the store.'
  const pdf = 'Free parking is behind the building.'
  const published = publishedContent => ({ published: true, publishedContent })
  const ask = (...answers) => findPublishedKnowledgeAnswer('where is parking', answers.map(published))
  assert.equal(ask(typed, pdf), typed)
  assert.equal(ask(pdf, typed), pdf)
  assert.equal(ask(pdf, 'Complimentary parking is available behind our shop.'), pdf)
  assert.equal(ask(pdf, 'Free parking is in front of the store.'), null)
  assert.equal(ask(pdf, 'Paid parking is behind the store.'), null)
  assert.equal(ask(pdf, 'Free parking is behind the store on Sundays only.'), null)
  assert.equal(ask(typed, pdf, 'No parking is available.'), null)
  assert.equal(findPublishedKnowledgeAnswer('Where can I park?', [
    published(pdf), published(typed), { published: false, publishedContent: 'Parking is on Main Street.' },
  ]), pdf)
})

test('public source matching requires approved, direct and unambiguous evidence', () => {
  const approved = [{ published: true, publishedContent: 'A haircut costs ₹299.' }]
  assert.equal(findPublishedKnowledgeAnswer('How much does a haircut cost?', approved), 'A haircut costs ₹299.')
  assert.equal(findPublishedKnowledgeAnswer('How much does a haircut cost?', [{ published: true, publishedContent: 'Haircuts are available by appointment.' }]), null)
  assert.equal(findPublishedKnowledgeAnswer('How much does a haircut cost?', [
    ...approved,
    { published: true, publishedContent: 'A haircut costs ₹499.' },
  ]), null)
  assert.equal(findPublishedKnowledgeAnswer('How much does a haircut cost?', [{ published: false, publishedContent: 'A haircut costs ₹299.' }]), null)
})

function haircutShop(price) {
  return {
    faqs: [],
    knowledgeSources: [{ title: 'Haircut prices', content: `A haircut costs ₹${price}` }],
  }
}

test('a paraphrased delivery question selects the saved FAQ and returns its original answer', async () => {
  let calls = 0
  const answer = await answerFromShop('Is home delivery available?', homeDeliveryShop, async (_question, candidates) => {
    calls += 1
    return candidates.find((candidate) => candidate.text.includes('Do you offer home delivery?'))?.id
  })
  assert.equal(answer, 'Yes, home delivery is available across the city.')
  assert.equal(calls, 1)
})

test('semantic selection returns each shop’s saved haircut excerpt and title', async () => {
  for (const [price, expected] of [['299', 'Haircut prices: A haircut costs ₹299'], ['499', 'Haircut prices: A haircut costs ₹499']]) {
    const shop = haircutShop(price)
    const answer = await semanticAnswer('How much does a haircut cost?', shop, async (_question, candidates) => (
      candidates.find((candidate) => candidate.text.includes(`₹${price}`))?.id
    ))
    assert.equal(answer, expected)
  }
})

test('unrelated questions, invalid candidate IDs, and timeouts keep the fallback', async () => {
  const shop = haircutShop('299')
  const unrelated = await answerFromShop('Can you repair airplanes?', shop, async () => null)
  const invalid = await answerFromShop('Tell me about trim pricing', shop, async () => 'not-a-candidate')
  const timedOut = await answerFromShop('Tell me about trim pricing', shop, async () => {
    const error = new Error('mock model timeout')
    error.name = 'TimeoutError'
    throw error
  })
  assert.equal(unrelated, noKnowledgeAnswer)
  assert.equal(invalid, noKnowledgeAnswer)
  assert.equal(timedOut, noKnowledgeAnswer)
})

test('exact FAQ and local text matches do not call the model', async () => {
  let calls = 0
  const model = async () => { calls += 1; return null }
  const faqAnswer = await answerFromShop('Do you offer home delivery?', homeDeliveryShop, model)
  assert.equal(faqAnswer, homeDeliveryShop.faqs[0].answer)
  const localAnswer = await answerFromShop('How much does a haircut cost?', haircutShop('299'), model)
  assert.equal(localAnswer, 'Haircut prices: A haircut costs ₹299')
  assert.equal(calls, 0)
})

test('semantic requests contain only the current shop’s FAQ and source candidates', async () => {
  const shops = [haircutShop('299'), haircutShop('499')]
  const requests = []
  for (const shop of shops) {
    await semanticAnswer('What is the service price?', shop, async (_question, candidates) => {
      requests.push(candidates.map(({ text }) => text).join('\n'))
      return null
    })
  }
  assert.match(requests[0], /₹299/)
  assert.doesNotMatch(requests[0], /₹499/)
  assert.match(requests[1], /₹499/)
  assert.doesNotMatch(requests[1], /₹299/)
  const bounded = buildSemanticCandidates({ faqs: Array.from({ length: 10 }, (_, i) => ({ question: `Question ${i}`, answer: `Answer ${i}` })), knowledgeSources: Array.from({ length: 40 }, (_, i) => ({ title: `Source ${i}`, content: 'A paragraph. Another paragraph.' })) })
  assert.equal(bounded.length, 15)
  assert.ok(bounded.every((candidate) => candidate.text.length <= 600))
})

test('development diagnostics report safe outcomes without question or source text', async () => {
  const originalInfo = console.info
  const logs = []
  console.info = (...values) => logs.push(values.join(' '))
  try {
    await answerFromShop('How tall is Mount Everest?', {
      faqs: [],
      knowledgeSources: [{ title: 'Private pricing note', content: 'A haircut costs ₹299' }],
    }, async (_question, candidates) => candidates.find((candidate) => candidate.id === 'source-1-1')?.id, 'diagnostic-test-id')
  } finally {
    console.info = originalInfo
  }
  const output = logs.join('\n')
  assert.match(output, /"outcome":"matched"/)
  assert.match(output, /"candidateType":"source"/)
  assert.doesNotMatch(output, /Mount Everest|Private pricing note|A haircut costs|₹299/)
})
