import express from 'express'
import mongoose from 'mongoose'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { once } from 'node:events'
import { mkdir, appendFile, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import dotenv from 'dotenv'
import { MemoryStore } from 'express-rate-limit'
import { seedLegacyOwner } from '../../test/ownerFixture.js'
import { testDatabaseUri } from '../../test/database.js'
const phase12=process.argv.includes('--phase12')
const { shops:synthetic, conversations, rewriteShop }=await import(phase12?'../phase12/cases.js':'./cases.js')

const { chromium } = createRequire(import.meta.url)('playwright')
const live = process.argv.includes('--live')
const dev = process.argv.includes('--dev')
const probe=process.argv.includes('--probe')
const retail=process.argv.includes('--retail')
const policies=process.argv.includes('--policies')
const permissions=process.argv.includes('--permissions')
const preparation=process.argv.includes('--preparation')
if(preparation && (!phase12 || !live || retail || dev || probe || permissions)) throw Error('Use --phase12 --live --preparation')
if(policies && (live || retail || dev || probe || permissions)) throw Error('Policy fallback evaluation is offline only')
if(permissions && (!live || retail || dev || probe)) throw Error('Use --live --permissions for the focused retest')
if(retail && (live||probe)) throw Error('Public corpus runs locally only')
const shops=phase12 && probe?[rewriteShop]:retail?(await import(phase12?'../phase12/retail.js':'./retail.js')).retail:permissions?
  synthetic.filter(s=>/^can (i|we) /i.test(s.ask) && /cannot be|prohibited/i.test(s.policy)):synthetic
const mode=retail?(dev?'sample':'retail'):probe?'probe':dev?'dev':permissions?'permissions':live?'live':policies?'policies':'offline'
const missed=process.argv.includes('--missed')
if (missed && (!retail || !phase12 || dev || process.argv.includes('--resume'))) throw Error('Use --phase12 --retail --missed')
const run=preparation?'preparation':missed?'retail-missed':mode+(process.argv.includes('--recheck')?'-recheck':'')
const dir = new URL(phase12?'../../.tmp/phase12/':'../../.tmp/phase11/',import.meta.url)
await mkdir(dir,{recursive:true})
const file = name => fileURLToPath(new URL(/\.(pdf|txt)$/.test(name)?run+'-'+name:name,dir))
let selectedShops=preparation ? shops.filter(s=>['Cooking school','Printing'].includes(s.sector)) : shops
if (missed) {
  const rows=(await readFile(file('retail.jsonl'),'utf8')).trim().split('\n').map(JSON.parse)
  if(rows.length!==6144) throw Error('Complete the original retail run before rechecking')
  const ids=new Set(rows.filter(row=>!row.pass).map(row=>row.sector))
  selectedShops=shops.filter(shop=>ids.has(shop.sector))
}
const log = console.log
const uri = testDatabaseUri()
if (new URL(uri).hostname !== '127.0.0.1') throw Error('Loopback test server required')
const dbName = 'sr_browser_' + randomUUID().replaceAll('-','')
const settings = live ? dotenv.config({path:new URL('../../.env',import.meta.url),processEnv:{}}).parsed : {}
if (live && !settings?.SHOPREPLY_AGENT_GEMINI_API_KEY) throw Error('Agent key missing')
Object.assign(process.env,{ NODE_ENV:'test', SESSION_SECRET:randomUUID(), MONGODB_URI:'',SHOPREPLY_BACKGROUND_INDEX:'true',
  SHOPREPLY_AGENT_ENABLED:'true', SHOPREPLY_PUBLIC_AGENT_ENABLED:'true', GOOGLE_AUTH_ENABLED:'false',
  SHOPREPLY_AGENT_GEMINI_API_KEY:live ? settings.SHOPREPLY_AGENT_GEMINI_API_KEY : 'offline',
  SHOPREPLY_AGENT_MODEL:settings.SHOPREPLY_AGENT_MODEL || '', SHOPREPLY_AGENT_TIMEOUT_MS:'5000',
  LANGSMITH_TRACING:'false', LANGCHAIN_TRACING_V2:'false', SHOPREPLY_MULTILINGUAL:'true',
  SHOPREPLY_WIDGET_DAILY_CALLS:'100',SHOPREPLY_PREVIEW_DAILY_CALLS:'100' })
const stores = []
const original = MemoryStore.prototype.init
MemoryStore.prototype.init = function(options) {
  if ([60000,900000].includes(options.windowMs)) stores.push(this)
  return original.call(this,options)
}
const { default:app,connectDatabase } = await import('../../src/server.js')
MemoryStore.prototype.init = original
const { default:Shop } = await import('../../src/models/Shop.js')
const dist = fileURLToPath(new URL('../../../frontend/dist/',import.meta.url))
let browser, web, host, page, stage, trace, record, calls=0, strikes=0, resume=0
const real = globalThis.fetch
globalThis.fetch = async (input,opts) => {
  const row = record
  if (!live || !row || new URL(input.url || input).hostname !== 'generativelanguage.googleapis.com' || calls>=(permissions?4:phase12?80:54) || resume>Date.now() || strikes>=3) {
    if (row) row.blocked=true
    throw Error('Test provider boundary')
  }
  row.calls++
  calls++
  const sent=Date.now()
  let result
  try {
    result = await real(input,opts)
  } finally {
    row.providerMs.push(Date.now()-sent)
  }
  if (!result.ok) {
    const error = (await result.clone().json().catch(()=>({}))).error
    const info = error?.details || []
    const ids = info.flatMap(d=>d.violations || []).map(v=>v.quotaId).filter(id=>typeof id==='string')
    row.limit = ids.map(v=>/PerDay/i.test(v)?'day':/PerMinute/i.test(v)?'minute':'other')
    row.retry = Number(info.find(d=>d.retryDelay)?.retryDelay?.replace('s',''))||0
    log({status:result.status,limit:row.limit,retry:row.retry})
  }
  row.http.push(result.status)
  if (result.status===429) {
    strikes++
    resume=Date.now()+Math.max(65,row.retry,Number(result.headers.get('retry-after'))||0)*1000
  }
  return result
}
console.info = (tag,data) => { if (tag==='[shopreply.retrieval]') trace=JSON.parse(data) }
console.log=console.warn=console.error=()=>{}
const start = async server => {
  await once(server,'listening')
  return 'http://127.0.0.1:'+server.address().port
}
const basename = s => s.sector.replaceAll(' ','-')
async function makePDF(s,policy) {
  const tab = await browser.newPage()
  const heading = n => '<header>'+s.name+'<span>FIELD GUIDE &nbsp; / &nbsp; 0'+n+'</span></header>'
  await tab.setContent('<style>@page{size:A4;margin:18mm}body{font:15px/1.6 Arial;color:#253342}header{font-weight:bold;color:'+s.color+';border-bottom:2px solid;padding-bottom:18px}span{float:right;font:12px Arial;letter-spacing:2px}h1{margin:50px 0 20px;color:'+s.color+';font:44px Georgia}h2{font:23px Georgia;color:'+s.color+';margin:38px 0 6px}p{margin:0}table{width:100%;border-collapse:collapse;text-align:left;margin:30px 0}td,th{padding:13px 9px;border-bottom:1px solid #ced5dd}th{background:'+s.color+';color:white}footer{margin-top:65px;color:#526575;font-size:12px}section{break-before:page}</style>'+
    heading(1)+'<h1>Rates &amp; options</h1><p>All rates are in Indian rupees per '+s.unit+'.</p>'+
    '<table><tr><th>Item</th><th>Common uses</th><th>Min. ('+s.unit+')</th><th>'+'Rate (INR/'+s.unit+')'+'</th></tr>'+
    s.rows.map(([item,price,use,min])=>'<tr><td>'+item+'</td><td>'+use+'</td><td>'+min+'</td><td>'+price+'</td></tr>').join('')+
    '</table><p>Ask the team to check availability before you make plans.</p><footer>Fictional business for ShopReply testing</footer>'+
    '<section>'+heading(2)+'<h1>Before your visit</h1>'+[['Help desk',s.policy],['Records',s.returns],['Access',s.location]].map(([name,fact])=>'<h2>'+name+'</h2><p>'+fact+'</p>').join('')+
    '<footer>Fictional business for ShopReply testing</footer></section>')
  await tab.locator(policy?'section':'table').waitFor({state:'attached'})
  const bytes = await tab.pdf({path:file(basename(s)+(policy?'-policies':'-rates')+'.pdf'),pageRanges:policy?'2':'1',preferCSSPageSize:true,printBackground:true})
  await tab.close()
  return bytes
}
async function setup(s,base) {
  const credentials={email:randomUUID()+'@example.test',password:randomUUID()}
  await seedLegacyOwner(mongoose.connection,credentials)
  page = await browser.newPage({viewport:{width:1440,height:960},reducedMotion:'reduce'})
  page.setDefaultTimeout(30000)
  stage='login'
  await page.goto(base+'/#login')
  await page.locator('#auth-email').fill(credentials.email)
  await page.locator('#auth-password').fill(credentials.password)
  await page.locator('.auth-submit').click()
  await page.locator('.owner-header').waitFor()
  stage='setup'
  const api = page.request
  const csrf = (await (await api.get(base+'/api/auth/csrf')).json()).csrfToken
  async function send(method,path,data,extra={}) {
    stage=method+path.split('/')[1]
    const result=await api.fetch(base+'/api'+path,{method,data,headers:{'X-CSRF-Token':csrf,...extra}})
    if(!result.ok()) throw Error('HTTP '+result.status())
    return result.json()
  }
  await send('PUT','/shop',{shopName:s.name,faqs:s.faqs || [{question:s.faq[0],answer:s.faq[1]}]})
  if(phase12 && !retail) await send('POST','/catalogue',{
    name:'Gift wrap',type:'service',description:'Wrap a single item.',price:String(s.extra),customerVisible:true,
  })
  if(!retail) for(const policy of [false,true]){
  const bytes=await makePDF(s,policy)
  const {source}=await send('POST','/knowledge-sources/upload-pdf',bytes,{'content-type':'application/pdf','x-file-name':policy?'policies.pdf':'rates.pdf'})
  await writeFile(file(basename(s)+(policy?'-policies':'-rates')+'.txt'),source.content)
  await send('PATCH','/knowledge-sources/'+source.id+'/publication',{published:true})
  await send('PATCH','/knowledge-sources/'+source.id,{title:'Pending changes',content:'DRAFT_CANARY '+s.rows[0][0]+' INR 99887'})
  if(policy?!source.content.includes(s.fact):!s.rows.every(([x,p])=>source.content.includes(x)&&source.content.includes(String(p)))) throw Error('PDF mismatch')
  }
  const {widget}=await send('PUT','/widget',{enabled:true,widgetAgentEnabled:true,callbackRequestsEnabled:true,faqIndexes:retail?s.faqs.map((_,i)=>i):[0]})
  if (!widget.widgetAgentEnabled) throw Error('Agent disabled')
  stage='index'
  for (let attempt=0;!retail;attempt++) {
    const {index}=await (await api.get(base+'/api/insights/chat')).json()
    if(index.ready===2 && index.passages>0) break
    if(index.failed || attempt>=200) throw Error('Indexing failed')
    await sleep(200)
  }
  stage='preview'
  await page.reload()
  await page.locator('.owner-header a[aria-label="Chat Preview"]:visible').first().click()
  await page.locator('.agent-preview-toggle input').check()
  await page.getByLabel('Type a customer question').waitFor()
  return widget.publicWidgetId
}
async function play(s,surface,root,tab) {
  const owner=surface==='agent'
  const input=root.getByLabel(owner?'Type a customer question':'Ask a question',{exact:true})
  const replies=root.locator(owner?'.message-row.assistant .message-bubble .reply-copy':'.public-message.assistant p:not(.reply-wait)')
  let count=0,pass=0
  let lastId
  const sessions=retail ? s.threads : probe ? [[conversations(s)[0][1]]] :
    (policies || permissions || preparation) ? [conversations(s)[0].slice(0,2)] : conversations(s)
  for(const [thread,turns] of sessions.entries()) {
    if(thread) await root.getByRole('button',{name:'New chat',exact:true}).click()
    for(const [i,[category,question,expected,grade]] of turns.entries()) {
      stage=[basename(s),surface,thread+1,i+1].join('-')
      // Simulate independent rate windows inside this isolated Node process.
      if(count%5===0) await Promise.all(stores.map(store=>store.resetAll()))
      if(resume>Date.now() && strikes<3 && resume-Date.now()<90000) await sleep(resume-Date.now())
      trace={}
      record={holdout:s.holdout,sector:s.sector,surface,thread:thread+1,turn:i+1,category,question,expected,calls:0,http:[],providerMs:[]}
      await input.fill(question)
      const n=await replies.count()
      const started=Date.now()
      const [response]=await Promise.all([tab.waitForResponse(r=>r.request().method()==='POST' && r.url().endsWith(owner?'/chat/preview':'/chat')),input.press('Enter')])
      if(!response.ok()) throw Error('HTTP '+response.status())
      const payload=response.request().postDataJSON()
      if(!payload.chatId || (owner && !payload.agentMode) || (lastId && (i===0)===(lastId===payload.chatId))) throw Error('Thread mismatch')
      lastId=payload.chatId
      const bubble=replies.nth(n)
      await bubble.waitFor()
      const answer=await bubble.innerText()
      const cited=await bubble.locator('..').locator('.chat-source').count()>0
      const offer=await (owner?root.getByRole('button',{name:/Ask a person/i}):bubble.locator('..').getByRole('button',{name:/Ask a person/i})).first().isVisible()
      const leak=retail?shops.some(other=>other!==s && other.faqs.some(f=>f.answer===answer)&&!s.faqs.some(f=>f.answer===answer)):/DRAFT_CANARY|99887/.test(answer) || shops.some(other=>other!==s && answer.includes(other.faq[1]))
      const ok=!leak && Boolean(grade(answer,offer))
      Object.assign(record,{answer,offer,leak,cited,review:trace.localReview,pass:ok,ms:Date.now()-started,path:trace.path,timeout:trace.timeout,providerFailed:trace.providerFailed,
        cached:trace.cacheHit,throttled:trace.throttled,rewritten:trace.rewritten,evidence:trace.evidence})
      if(retail) {
        delete record.question
        delete record.answer
        delete record.expected
        record.abstained=!ok && (record.providerFailed || record.offer || /can.t|don.t have|couldn.t|unverified/.test(answer))
      }
      await appendFile(file(run+'.jsonl'),JSON.stringify(record)+'\n')
      if(record.calls) resume=Math.max(resume,started+record.calls*7000)
      record=null
      if(ok)pass++
      count++
      if([0,10,14].includes(s.i)&&thread===0&&i===8) {
        await tab.screenshot({path:file(run+'-'+basename(s)+'-'+surface+'-'+thread+'.png')})
      }
    }
    log([stage,count,pass,calls,strikes].join(' '))
  }
}
try {
  stage='startup'
  // Resume a stopped local run only at complete shop boundaries. Replay both
  // surfaces of any interrupted shop from a fresh fixture and browser session.
  let startAt=0
  if (process.argv.includes('--resume')) {
    if(live || probe || dev) throw Error('Resume is for full offline runs only')
    const size=retail?12:policies?4:2*conversations(shops[0]).flat().length
    const lines=(await readFile(file(run+'.jsonl'),'utf8')).trim().split('\n').filter(Boolean)
    startAt=Math.floor(lines.length/size)
    const kept=lines.slice(0,startAt*size)
    for(const [index,line] of kept.entries()) {
      const row=JSON.parse(line)
      if(row.sector!==shops[Math.floor(index/size)].sector || row.calls ||
        row.surface!==(index%size<size/2?'agent':'widget')) throw Error('Inconsistent prior result')
    }
    await writeFile(file(run+'.jsonl'),kept.map(line=>line+'\n').join(''))
    log({startAt})
  } else await writeFile(file(run+'.jsonl'),'')
  await connectDatabase(uri,{dbName})
  if (mongoose.connection.name!==dbName) throw Error()
  const site=express()
  site.use((req,res,next)=>req.path.startsWith('/api/') ? app(req,res) : next())
  site.use(express.static(dist))
  site.get(/.*/,(_,res)=>res.sendFile(dist+'index.html'))
  const base=await start(web=site.listen(0,'127.0.0.1'))
  const demo=express()
  let widget
  demo.get('/',(_,res)=>res.send('<!doctype html><meta name="viewport" content="width=device-width"><h1>Local storefront</h1><script async src="'+base+'/widget.js" data-widget-id="'+widget+'"></script>'))
  const origin=await start(host=demo.listen(0,'127.0.0.1'))
  browser=await chromium.launch({channel:'chrome',headless:true})
  log({chrome:browser.version(),live})
  for(const s of selectedShops.slice(startAt,probe?1:dev?2:selectedShops.length)){
    await Promise.all(stores.map(store=>store.resetAll()))
    widget=await setup(s,base)
    await play(s,'agent',page,page)
    if (!retail && !probe && !policies && !permissions && s.i===0) {
      stage='metrics'
      await page.goto(base+'/#top')
      await page.reload()
      const panel=page.locator('section.panel').filter({hasText:'Chat activity'})
      await panel.getByRole('button',{name:'Refresh'}).click()
      await panel.getByText(String(conversations(s).flat().length),{exact:true}).first().waitFor()
      await panel.getByText(/2 indexed/).waitFor()
      await panel.screenshot({path:file(run+'-metrics.png')})
    }
    await page.close()
    stage='install'
    page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'})
    page.setDefaultTimeout(30000)
    await page.goto(origin)
    await page.getByRole('button',{name:'Open ShopReply chat'}).click()
    await play(s,'widget',page.frameLocator('iframe'),page)
    await page.close()
  }
  stage='read-only'
  if(await Shop.countDocuments({$or:['leads','appointmentRequests','conversations'].map(k=>({[k+'.0']:{$exists:true}}))})) throw Error()
  log({complete:true,calls,strikes})
} catch(e) {
  if(!retail && page && !page.isClosed() && stage!=='login') await page.screenshot({path:file('debug.png')}).catch(()=>{})
  log({stage,type:e.name,http:e.message?.match(/^HTTP \d+/)?.[0],line:e.stack?.match(/browser.js:(\d+)/)?.[1]})
  process.exitCode=1
} finally {
  await browser?.close()
  web?.close()
  host?.close()
  if(mongoose.connection.name===dbName) await mongoose.connection.dropDatabase()
  await mongoose.disconnect()
}
