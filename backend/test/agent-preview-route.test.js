import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, test } from 'node:test'
import dotenv from 'dotenv'
import mongoose from 'mongoose'
import request from 'supertest'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

dotenv.config({ path: resolve(dirname(fileURLToPath(import.meta.url)), '../.env') })

const databaseName = `sr_agent_route_${Date.now()}`
const password = `Test-${randomBytes(18).toString('base64url')}`
let app
let owner
let csrfToken
let connectDatabase
let previousEnabled
let previousApiKey

before(async () => {
  const uri = process.env.MONGODB_URI?.trim()
  assert.ok(uri, 'MONGODB_URI must be configured for the isolated agent route test')
  previousEnabled = process.env.SHOPREPLY_AGENT_ENABLED
  previousApiKey = process.env.SHOPREPLY_AGENT_GEMINI_API_KEY
  process.env.SHOPREPLY_AGENT_ENABLED = 'false'
  process.env.SHOPREPLY_AGENT_GEMINI_API_KEY = ''

  const backend = await import('../src/server.js')
  app = backend.default
  connectDatabase = backend.connectDatabase
  await connectDatabase(uri, { dbName: databaseName, serverSelectionTimeoutMS: 15000 })

  owner = request.agent(app)
  csrfToken = (await owner.get('/api/auth/csrf').expect(200)).body.csrfToken
  await owner.post('/api/auth/register')
    .set('X-CSRF-Token', csrfToken)
    .send({ email: `agent-route-${Date.now()}@test.invalid`, password })
    .expect(201)
})

after(async () => {
  if (previousEnabled === undefined) delete process.env.SHOPREPLY_AGENT_ENABLED
  else process.env.SHOPREPLY_AGENT_ENABLED = previousEnabled
  if (previousApiKey === undefined) delete process.env.SHOPREPLY_AGENT_GEMINI_API_KEY
  else process.env.SHOPREPLY_AGENT_GEMINI_API_KEY = previousApiKey
  if (mongoose.connection.readyState === 1 && mongoose.connection.name === databaseName) {
    await mongoose.connection.dropDatabase()
  }
  await mongoose.disconnect()
})

test('private preview identifies whether agent mode reached the route and separates disabled from missing key', async () => {
  const disabled = await owner.post('/api/chat/preview')
    .set('X-CSRF-Token', csrfToken)
    .send({ question: 'What are your opening hours?', agentMode: true })
    .expect(200)
  assert.equal(disabled.headers['x-shopreply-agent-request'], 'requested')
  assert.equal(disabled.headers['x-shopreply-agent-outcome'], 'disabled')
  assert.equal(disabled.body.agentStatus, 'disabled')
  assert.match(disabled.body.agentMessage, /disabled in the backend/u)
  assert.match(disabled.body.answer, /Monday to Saturday/u)

  process.env.SHOPREPLY_AGENT_ENABLED = 'true'
  process.env.SHOPREPLY_AGENT_GEMINI_API_KEY = ''
  const missingKey = await owner.post('/api/chat/preview')
    .set('X-CSRF-Token', csrfToken)
    .send({ question: 'What are your opening hours?', agentMode: true })
    .expect(200)
  assert.equal(missingKey.headers['x-shopreply-agent-request'], 'requested')
  assert.equal(missingKey.headers['x-shopreply-agent-outcome'], 'missing_api_key')
  assert.equal(missingKey.body.agentStatus, 'missing_api_key')
  assert.match(missingKey.body.agentMessage, /key is not configured/u)

  const standard = await owner.post('/api/chat/preview')
    .set('X-CSRF-Token', csrfToken)
    .send({ question: 'What are your opening hours?' })
    .expect(200)
  assert.equal(standard.headers['x-shopreply-agent-request'], 'standard')
  assert.equal(standard.headers['x-shopreply-agent-outcome'], undefined)
  assert.equal(standard.body.agentStatus, undefined)
  assert.equal(standard.body.answer, disabled.body.answer)
})
