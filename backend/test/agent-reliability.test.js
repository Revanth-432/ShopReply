import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createOwnerAgent, runOwnerAgentWithFallback } from '../src/services/ownerAgent.js'

const decision = {
  intent: 'knowledge', replyLanguage: 'en', appointmentRequested: false,
  catalogue: null, knowledgeQuery: 'hours', serviceChoice: null, serviceName: null, date: null, time: null,
}
const error = status => Object.assign(new Error('untrusted'), { status })

function fixture(invoke, options = {}) {
  const trace = {}
  const agent = createOwnerAgent({
    trace, model: { withStructuredOutput: () => ({ invoke }) },
    searchKnowledge: async () => ({ found: true, answer: 'Monday' }), ...options,
  })
  const ask = (question = 'What are your hours?') => runOwnerAgentWithFallback(
    { invoke: () => agent.invoke(question) }, () => 'Standard',
  )
  return { trace, ask }
}

test('clear strict and inclusive catalogue questions need no model, including zero matches', async () => {
  const calls = []
  const { trace, ask } = fixture(() => assert.fail(), {
    searchCatalogue: async args => {
      calls.push(args)
      const { amount, comparison } = args.budget
      return amount > 400 || (amount === 400 && comparison === 'up_to') ? [{ name: 'Haircut', pricePaise: 40000 }] : []
    },
  })
  for (const [question, included] of [
    ['500 se kam services',true], ['400 se kam services',false], ['400 tak services',true],
    ['400 lopu services',false], ['400 varaku services',true], ['400 से कम सेवाएं',false],
    ['400 వరకు సేవలు',true], ['Show services under ₹400.',false], ['Show services up to 400.',true],
  ]) {
    const result = await ask(question)
    assert.equal(result.agentStatus, 'used', question)
    assert.equal(result.answer.includes('₹400'), included, question)
    assert.ok(result.answer)
    assert.equal(calls.at(-1).type, 'service')
    assert.equal(trace.path, 'local_budget')
    assert.equal(trace.attempts, undefined)
  }
  assert.equal(calls.length, 9)
})

test('classifier retries only a transient failure, within the original deadline', async () => {
  let calls = 0
  const { trace, ask } = fixture(async () => {
    if (++calls === 1) throw error(503)
    return decision
  })
  assert.equal((await ask()).answer, 'Monday')
  assert.equal(calls, 2)
  assert.equal(trace.providerStatus, 503)
  assert.equal(trace.stage, 'complete')
})

test('throttling, invalid or empty structures, unavailable model and tool failures stay separate', async () => {
  for (const [invoke, expected] of [
    [async () => { throw error(429) }, 'classifier'],
    [async () => { throw new Error() }, 'classifier'],
    [async () => null, 'validation'],
    [async () => ({ ...decision, intent: 'write' }), 'validation'],
    [async () => decision, 'knowledge_tool'],
  ]) {
    const { trace, ask } = fixture(invoke, { searchKnowledge: async () => { throw error(503) } })
    const result = await ask()
    assert.equal(result.answer, 'Standard')
    assert.equal(result.agentStatus, 'unavailable')
    assert.equal(trace.stage, expected)
    assert.equal(trace.attempts, 1)
    assert.ok(!JSON.stringify(trace).includes('untrusted'))
  }
})

test('a stalled classifier is cancelled and falls back once', async () => {
  let signal
  const { trace, ask } = fixture((_, options) => {
    signal = options.signal
    return new Promise(() => {})
  }, { timeoutMs: 100 })
  const result = await ask()
  assert.equal(result.answer, 'Standard')
  assert.equal(trace.timeout, true)
  assert.equal(trace.attempts, 1)
  assert.ok(signal.aborted)
})
