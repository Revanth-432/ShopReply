import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ownerFetch, setOwnerEmail } from '../src/ownerFetch.js'

const write = { method: 'POST', body: '{"demo":true}', headers: { 'X-CSRF-Token': 'expired', 'Idempotency-Key': 'test' } }
const invalid = () => Response.json({ code: 'CSRF_INVALID' }, { status: 403 })
function setup(t, responses) {
  const calls = []
  const events = []
  const original = globalThis.fetch
  globalThis.window = { dispatchEvent: event => events.push(event.type), location: { reload: () => events.push('expired') } }
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options })
    const response = responses.shift()
    if (response instanceof Error) throw response
    return response
  }
  setOwnerEmail('owner@example.test')
  t.after(() => {
    setOwnerEmail(undefined)
    globalThis.fetch = original
    delete globalThis.window
  })
  return { calls, events }
}

test('recover the same account once after an explicit CSRF rejection, preserving body and idempotency key', async t => {
  const { calls, events } = setup(t, [
    invalid(), Response.json({ user: { email: 'owner@example.test' } }), Response.json({ csrfToken: 'fresh' }), invalid(),
  ])
  assert.equal((await ownerFetch('/api/catalogue', write)).status, 403)
  assert.deepEqual(calls.map(c => c.url), ['/api/catalogue','/api/auth/me','/api/auth/csrf','/api/catalogue'])
  assert.equal(calls[3].options.body, write.body)
  assert.equal(calls[3].options.headers.get('Idempotency-Key'), 'test')
  assert.equal(calls[3].options.headers.get('X-CSRF-Token'), 'fresh')
  assert.deepEqual(events, ['shopreply-token'])
})

test('never replay a rejected change for another account, or on uncertain outcomes', async t => {
  const { calls, events } = setup(t, [
    invalid(), Response.json({ user: { email: 'other@example.test' } }),
    new Response('', { status: 401 }), new Response('', { status: 503 }), new Error('offline'),
  ])
  for (const status of [403,401,503]) assert.equal((await ownerFetch('/api/shop', write)).status, status)
  await assert.rejects(ownerFetch('/api/shop', write), /offline/)
  assert.deepEqual(events, ['expired','expired'])
  assert.equal(calls.length, 5)
})

test('a failed sign-in remains in the form without a reload', async t => {
  const { events } = setup(t, [new Response('', { status: 401 })])
  setOwnerEmail(undefined)
  assert.equal((await ownerFetch('/api/auth/login', write)).status, 401)
  assert.deepEqual(events, [])
})
