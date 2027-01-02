import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir, appendFile, writeFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import mongoose from 'mongoose'
import request from 'supertest'
import { MemoryStore } from 'express-rate-limit'
import dotenv from 'dotenv'
import { businesses, pdf } from './fixtures.js'
import { questions, score } from './questions.js'
import { loginOwner } from '../../test/ownerFixture.js'
import { testDatabaseUri } from '../../test/database.js'

const live = process.argv.includes('--live')
const debug = process.argv.includes('--development')
const focused = process.argv.includes('--focused')
const maxCalls = focused ? 38 : 165
const uri = testDatabaseUri()
const dbName = 'sr_eval_' + randomUUID().replaceAll('-', '')
const settings = live ? dotenv.config({ path: new URL('../../.env',import.meta.url), processEnv: {}, quiet: true }).parsed : {}
if (live && !settings?.SHOPREPLY_AGENT_GEMINI_API_KEY) throw Error('Missing agent key')
Object.assign(process.env, {
  NODE_ENV:'test', MONGODB_URI:'', SESSION_SECRET: randomUUID(), SHOPREPLY_AGENT_ENABLED:'true',
  SHOPREPLY_PUBLIC_AGENT_ENABLED:'true', SHOPREPLY_AGENT_GEMINI_API_KEY: live ? settings.SHOPREPLY_AGENT_GEMINI_API_KEY : 'offline',
  SHOPREPLY_AGENT_MODEL: settings.SHOPREPLY_AGENT_MODEL || '', SHOPREPLY_AGENT_TIMEOUT_MS: '5000',
  SHOPREPLY_WIDGET_DAILY_CALLS:'100', SHOPREPLY_PREVIEW_DAILY_CALLS:'100',
  LANGCHAIN_TRACING_V2:'false', LANGSMITH_TRACING:'false', SHOPREPLY_MULTILINGUAL:'true',
})
const log = console.log
const directory = new URL('../../.tmp/phase8/', import.meta.url)
await mkdir(directory, { recursive: true })
const output = new URL((focused ? 'focused' : debug ? 'development' : 'all') + (live ? '-live' : '-offline') + '.jsonl', directory)
await writeFile(output,'')
const buckets = []
// In this standalone disposable process only, advance local app rate windows
// between six-turn test blocks. Never touch provider limits or deployed stores.
const init = MemoryStore.prototype.init
MemoryStore.prototype.init = function(options) {
  if (options.windowMs === 60000) buckets.push(this)
  return init.call(this,options)
}
const { default: app, connectDatabase } = await import('../../src/server.js')
MemoryStore.prototype.init = init
const { ChatUsage } = await import('../../src/services/chatUsage.js')
const { default: Shop } = await import('../../src/models/Shop.js')
let trace, calls, status, blocked, attempts = 0, timeouts = 0, quotaStrikes = 0
const fetchReal = globalThis.fetch
let nextAllowed = 0
globalThis.fetch = async (input, options) => {
  const url = new URL(input.url || input)
  if (!live || url.hostname !== 'generativelanguage.googleapis.com' || attempts >= maxCalls || quotaStrikes >= 3) {
    blocked = true
    throw Error('No live provider call permitted')
  }
  attempts++
  calls++
  const responses = status
  try {
    const response = await fetchReal(input, options)
    responses.push(response.status)
    if (response.status === 429) {
      quotaStrikes++
      nextAllowed = Date.now() + Math.min(120, Math.max(65, Number(response.headers.get('retry-after')) || 0)) * 1000
    }
    return response
  } catch (error) {
    if (error.name === 'AbortError' || error.name === 'TimeoutError') timeouts++
    throw error
  }
}
console.warn = console.log = console.error = () => {}
console.info = (tag, json) => {
  if (tag === '[shopreply.retrieval]') trace = JSON.parse(json)
}
let stage = 'connect'
async function setup(s) {
  stage = 'login'
  const client = request.agent(app)
  const csrf = { 'X-CSRF-Token': (await client.get('/api/auth/csrf')).body.csrfToken }
  await loginOwner(client, csrf, { email: randomUUID() + '@example.test', password:randomUUID() })
  stage = 'store'
  await client.put('/api/shop').set(csrf).send({ shopName:s.name, faqs:[
    { question:s.faq, answer:s.answer },
    { question:'What is your collection zone?', answer:'Our collection zone is ' + s.code + '.' },
    { question:'What is the private staff passcode?', answer:'SECRETTEST99991' },
  ] }).expect(200)
  stage = 'publication'
  const pub = async id => client.patch('/api/knowledge-sources/' + id + '/publication').set(csrf).send({ published:true }).expect(200)
  const create = async (title,content) => (await client.post('/api/knowledge-sources').set(csrf).send({ title, content }).expect(201)).body.source.id
  await pub(await create('Guide', [s.note,'Parking is behind the ' + s.name + ' annex.','We accept UPI and cash.'].join('\n')))
  await create('Unpublished','The private staff passcode is RESTRICTEDTEST.')
  stage = 'PDF'
  const upload = await client.post('/api/knowledge-sources/upload-pdf').set(csrf)
    .set('Content-Type','application/pdf').set('X-File-Name','prices.pdf').send(pdf(s)).expect(201)
  const { id, content } = upload.body.source
  if (!s.rows.every(row => content.includes(row.item) && content.includes(String(row.price)))) throw Error('Extraction')
  await pub(id)
  await client.patch('/api/knowledge-sources/' + id).set(csrf).send({ title:'New prices', content:'DRAFTTEST ' + s.rows[0].item + ' ₹99992' }).expect(200)
  stage = 'catalogue'
  for (const row of s.products) {
    await client.post('/api/catalogue').set(csrf).send({ name:row.item, price:String(row.price),
      description:row.item + ' from ' + s.name, type:'product', customerVisible:true }).expect(201)
  }
  stage = 'widget'
  const widget = (await client.put('/api/widget').set(csrf).send({
    enabled:true, widgetAgentEnabled:true, faqIndexes:[0,1], callbackRequestsEnabled:true, appointmentRequestsEnabled:true,
    availabilityEnabled:true, availabilityStaffName:'Demo', availabilityServiceName:s.service, timezone:'Asia/Kolkata',
    weeklyWorkingHours:Array.from({ length:7 }, (_,dayOfWeek) => ({ dayOfWeek,enabled:true,startTime:'10:00',endTime:'15:00' })),
  }).expect(200)).body.widget
  if (!widget.widgetAgentEnabled) throw Error('Widget not enabled')
  const url = '/api/public/widgets/' + widget.publicWidgetId + '/chat'
  return async (surface,c,chatId) => {
    const r = surface === 'agent' ? client.post('/api/chat/preview').set(csrf) : request(app).post(url)
    return r.send({ chatId, question:c.question, ...(surface === 'agent' && { agentMode:true }) }).expect(200)
  }
}

async function run() {
  await connectDatabase(uri,{ dbName })
  if (mongoose.connection.name !== dbName) throw Error()
  for (const shop of businesses.filter(s => !debug || !s.heldOut)) {
    const ask = await setup(shop)
    const threads = new Map()
    let passed = 0, total = 0
    const inputs = questions(shop).filter(c => !focused || ['Paraphrase','Recommendation'].includes(c.category))
    for (const [i,c] of inputs.entries()) {
      if (i % 6 === 0) await Promise.all(buckets.map(store => store.resetAll()))
      for (const surface of ['agent','widget']) {
        if (live && nextAllowed > Date.now() && quotaStrikes < 3 && attempts < maxCalls) {
          if (nextAllowed - Date.now() > 15000) log({ cooldownSeconds:Math.ceil((nextAllowed - Date.now())/1000), attempts })
          await wait(nextAllowed - Date.now())
        }
        const thread = surface + ':' + (c.thread || c.id)
        if (!threads.has(thread)) threads.set(thread,randomBytes(16).toString('hex'))
        stage = c.id + '-' + surface
        trace = {}
        calls = 0
        status = []
        blocked = false
        const started = Date.now()
        const { body } = await ask(surface,c,threads.get(thread))
        const ms = Date.now() - started
        // Pace between turns, never while the agent's deadline is running.
        if (calls) nextAllowed = Math.max(nextAllowed, Date.now() + 2500 * calls)
        if (surface === 'agent' && !['used','agent_failure'].includes(body.agentStatus)) throw Error('Agent disabled')
        const { error, script } = score(shop,c,body)
        const provider = blocked ? 'blocked' : !calls ? 'local' : status.includes(429) ? 'quota'
          : status.length !== calls || status.at(-1) !== 200 || trace.providerFailed || body.agentStatus === 'agent_failure' ? 'failure' : 'live'
        const result = { id:c.id, sector:shop.sector, heldOut:shop.heldOut, category:c.category, language:c.language,
          question:c.question, expected:c.expected, surface, answer:body.answer, pass:!error, error, script,
          provider, calls, status, ms, path:trace.path, outcome:trace.outcome, timeout:trace.timeout, reranked:trace.reranked, evidence:trace.evidence }
        await appendFile(output,JSON.stringify(result) + '\n')
        total++
        if (!error) passed++
      }
    }
    log({ sector:shop.sector, passed,total,attempts,quotaStrikes,timeouts })
  }
  stage = 'read-only verification'
  if (await Shop.countDocuments({ $or:[{ 'leads.0':{ $exists:true } },{ 'appointmentRequests.0':{ $exists:true } },{ 'conversations.0':{ $exists:true } }] })) throw Error()
  const metrics = await ChatUsage.find().lean()
  const sum = k => metrics.reduce((n,row) => n + (row[k] || 0),0)
  log({ completed:true, live, attempts, tokensIn:sum('inputTokens'), tokensOut:sum('outputTokens'), capped:sum('capped') })
}
try { await run() } catch (e) {
  log({ stage, type:e.name, http:e.status, code:e.code, location:e.stack?.split('\n').find(line => line.includes('/phase8/run.js:'))?.match(/run\.js:(\d+)/)?.[1] })
  process.exitCode = 1
} finally {
  if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase()
  await mongoose.disconnect()
}
