export function faqErrors(rows) {
  const seen = new Map()
  return rows.map(({ question, answer }, index) => {
    const key = question.trim().replace(/\s+/gu, ' ').toLowerCase()
    if (!key && !answer.trim()) return {}
    if (!key) return { question: 'Enter a question for this answer.' }
    const errors = {}
    if (seen.has(key)) errors.question = 'This question is already in FAQ ' + seen.get(key) + '.'
    else seen.set(key, index + 1)
    if (!answer.trim()) errors.answer = 'Enter an answer for this question.'
    return errors
  })
}

export function faqPayload(rows) {
  return rows
    .filter(({ question, answer }) => question.trim() || answer.trim())
    .map(({ question, answer, previousIndex }) => ({
      question: question.trim(), answer: answer.trim(), previousIndex,
    }))
}
