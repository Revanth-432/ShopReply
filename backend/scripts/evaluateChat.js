// Explicit live smoke test. Only fictional records from a new disposable DB.
import { randomBytes, randomUUID } from 'node:crypto'
import mongoose from 'mongoose'
import request from 'supertest'
import dotenv from 'dotenv'
import { loginOwner } from '../test/ownerFixture.js'
import { testDatabaseUri } from '../test/database.js'

if (!process.argv.includes('--live')) throw Error('This check calls Gemini. Pass --live to run it.')
const { parsed: env } = dotenv.config({ path: new URL('../.env', import.meta.url), processEnv: {}, quiet: true })
const uri = testDatabaseUri()
const dbName = 'sr_live_' + randomUUID().replaceAll('-', '')
Object.assign(process.env, {
  NODE_ENV: 'test', MONGODB_URI: '', SESSION_SECRET: randomUUID(), SHOPREPLY_AGENT_ENABLED: 'true',
  SHOPREPLY_AGENT_GEMINI_API_KEY: env?.SHOPREPLY_AGENT_GEMINI_API_KEY || '',
  SHOPREPLY_AGENT_MODEL: env?.SHOPREPLY_AGENT_MODEL || '', SHOPREPLY_PUBLIC_AGENT_ENABLED: 'true',
  SHOPREPLY_AGENT_TIMEOUT_MS: '5000', SHOPREPLY_WIDGET_DAILY_CALLS: '6', SHOPREPLY_PREVIEW_DAILY_CALLS: '6',
  LANGCHAIN_TRACING_V2: 'false', LANGSMITH_TRACING: 'false',
})
if (!process.env.SHOPREPLY_AGENT_GEMINI_API_KEY) throw Error('No Gemini key configured')
const { default: app, connectDatabase } = await import('../src/server.js')
const { ChatUsage } = await import('../src/services/chatUsage.js')
const client = request.agent(app)
const question = 'I need fabric for windows. Which option is suitable for curtains and what is its rate per metre?'
const log = console.log
console.warn = console.error = console.log = () => {}
console.info = label => {
  if (!label.startsWith('[shopreply.agent_preview] ')) return
  const { failureStage, providerStatus, timeout } = JSON.parse(label.slice(label.indexOf('{')))
  if (failureStage) log({ failureStage, providerStatus, timeout })
}
let stage = 'setup'
try {
  await connectDatabase(uri, { dbName })
  if (mongoose.connection.name !== dbName) throw Error()
  const csrf = { 'X-CSRF-Token': (await client.get('/api/auth/csrf')).body.csrfToken }
  stage = 'sign-in'
  await loginOwner(client, csrf, { email: randomUUID() + '@example.test', password: randomUUID() })
  stage = 'fixtures'
  await client.put('/api/shop').set(csrf).send({ shopName: 'River Demo', faqs: [{ question: 'Hours?', answer: '9 to 5' }] }).expect(200)
  const source = await client.post('/api/knowledge-sources').set(csrf).send({
    title: 'Fictional price list', content: 'Fabric | Common uses | INR/m\nCotton | Shirts | 145\nLinen | Curtains | 320',
  }).expect(201)
  await client.patch('/api/knowledge-sources/' + source.body.source.id + '/publication').set(csrf).send({ published: true }).expect(200)
  const settings = await client.put('/api/widget').set(csrf).send({ enabled: true, faqIndexes: [0], widgetAgentEnabled: true }).expect(200)
  const widget = '/api/public/widgets/' + settings.body.widget.publicWidgetId + '/chat'
  for (stage of ['agent', 'widget']) {
    const post = stage === 'widget' ? request(app).post(widget) : client.post('/api/chat/preview').set(csrf)
    const reply = await post.send({ question, chatId: randomBytes(16).toString('hex'), agentMode: stage === 'agent' }).expect(200)
    const usage = await ChatUsage.findOne({ _id: new RegExp(':' + stage + ':') }).lean()
    const passed = usage?.providerCalls >= 1 && usage?.evidence >= 1 && /Linen.*₹320 per metre/s.test(reply.body.answer) &&
      !reply.body.answer.includes('₹145')
    log({ stage, passed, providerCalls: usage?.providerCalls, evidence: usage?.evidence, latency: usage?.elapsedMs,
      failures: usage?.failures || 0, tokens: (usage?.inputTokens || 0) + (usage?.outputTokens || 0) })
    if (!passed) process.exitCode = 1
  }
} catch (error) {
  log({ stage, error: error.name, status: error.status })
  process.exitCode = 1
} finally {
  if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase()
  await mongoose.disconnect()
}
