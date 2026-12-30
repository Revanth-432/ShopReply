import { test } from 'node:test'
import assert from 'node:assert/strict'
import { faqErrors, faqPayload } from '../src/faqRows.js'

test('empty rows disappear and retained FAQ origins follow the original rows', () => {
  const rows = [
    { question: '  ', answer: '' },
    { question: '  మీ పేరు? ', answer: 'Test ', previousIndex: 8 },
    { question: 'आपका नाम?', answer: 'Test', previousIndex: null },
  ]
  assert.deepEqual(faqErrors(rows), [{}, {}, {}])
  assert.deepEqual(faqPayload(rows), [
    { question: 'మీ పేరు?', answer: 'Test', previousIndex: 8 },
    { question: 'आपका नाम?', answer: 'Test', previousIndex: null },
  ])
})

test('incomplete rows and duplicates show errors on the corresponding fields', () => {
  const errors = faqErrors([
    { question: 'Gift   cards ఉన్నాయా?', answer: 'Yes' },
    { question: '  GIFT cards ఉన్నాయా? ', answer: ' ' },
    { question: '', answer: 'Alone' },
  ])
  assert.deepEqual(errors[0], {})
  assert.match(errors[1].question, /FAQ 1/)
  assert.match(errors[1].answer, /answer/)
  assert.match(errors[2].question, /question/)
})
