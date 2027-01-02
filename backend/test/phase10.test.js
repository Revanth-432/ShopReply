import { before, after, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import mongoose from 'mongoose'
import request from 'supertest'
import { testDatabaseUri } from './database.js'
import { loginOwner } from './ownerFixture.js'
import app, { connectDatabase } from '../src/server.js'
import { buildNextIndex } from '../src/services/publicationIndex.js'
import { PassageVector } from '../src/services/localSearch.js'
import { chatUsage } from '../src/services/chatUsage.js'
import { collectEvidence, corroboratedPolicy, renderEvidence } from '../src/services/previewReasoning.js'
import { businessTurn } from '../src/services/businessReasoning.js'
import { createOwnerAgent } from '../src/services/ownerAgent.js'

const dbName = 'sr_phase10_' + randomUUID().replaceAll('-','')
const menu = price => 'Item | Common uses | Rate (INR/day)\nAlpha | hiking | '+price+'\nBeta | hiking | 200'
before(async()=>{
  // NODE_ENV=test disables automatic dispatch. Advance the queued jobs by hand.
  process.env.NODE_ENV='test'
  delete process.env.SHOPREPLY_BACKGROUND_INDEX
  await connectDatabase(testDatabaseUri(),{dbName})
})
after(async()=>{
  if(mongoose.connection.name===dbName) await mongoose.connection.dropDatabase()
  await mongoose.disconnect()
})

async function owner() {
  const client=request.agent(app)
  const headers={'X-CSRF-Token':(await client.get('/api/auth/csrf')).body.csrfToken}
  await loginOwner(client,headers,{email:randomUUID()+'@example.test',password:randomUUID()})
  await client.put('/api/shop').set(headers).send({shopName:'Outdoor',faqs:[{question:'Where?',answer:'Station'}]}).expect(200)
  return {client,headers}
}

test('publication jobs never overwrite new versions or drafts and monitoring is owner-only',async()=>{
  const a=await owner(), b=await owner()
  const path='/api/insights/chat'
  await request(app).get(path).expect(401)
  const {source}=(await a.client.post('/api/knowledge-sources').set(a.headers).send({title:'List',content:menu(110)}).expect(201)).body
  const url='/api/knowledge-sources/'+source.id
  const publish=published=>a.client.patch(url+'/publication').set(a.headers).send({published}).expect(200)
  const edit=price=>a.client.patch(url).set(a.headers).send({title:'List',content:menu(price)}).expect(200)
  const metrics=async o=>(await o.client.get(path).expect(200)).body
  await publish(true)
  await edit(115)
  let shopId
  assert.equal(await buildNextIndex(async (id,texts)=>{
    shopId=id
    assert.match(texts.join(' '),/110/)
    assert.doesNotMatch(texts.join(' '),/115/)
    await publish(true)
    return 999
  }),true)
  assert.equal((await metrics(a)).index.processing,1)
  await edit(777)
  await buildNextIndex()
  const {index}=await metrics(a)
  assert.equal(index.ready,1)
  assert.ok(await PassageVector.countDocuments({shopId})>=index.passages)
  assert.ok(index.passages>=2 && index.passages<999)
  assert.equal(await buildNextIndex(),false)
  const usage=chatUsage(shopId,'widget',{cacheHit:true})
  await usage.record({unanswered:true})
  const stats=await metrics(a)
  assert.equal(stats.surfaces[1].misses,1)
  assert.equal(stats.surfaces[1].cached,1)
  assert.doesNotMatch(JSON.stringify(stats),/Outdoor|Alpha|777|shopId/)
  const unrelated=(await b.client.get(path+'?shopId='+shopId).expect(200)).body
  assert.equal(unrelated.index.ready,0)
  assert.equal(unrelated.surfaces[1].requests,0)
  await publish(true)
  await buildNextIndex(async()=>{throw Error('Synthetic failure')})
  assert.equal((await metrics(a)).index.failed,1)
  await publish(true)
  await buildNextIndex(async()=>{await publish(false);return 1})
  assert.equal((await metrics(a)).index.ready,0)
  assert.equal(await buildNextIndex(),false)
})

test('policy prose survives price-table competition and a heading is not an answer',()=>{
  const question='What proof should I bring for hire?'
  const text='Bring photo identification and a deposit of INR 700.'
  const sources=[{published:true,publishedContent:menu(90)+'\nProof\n'+text},{published:false,publishedContent:'Private policy.'}]
  const rows=collectEvidence({queries:[question],items:[],sources,faqs:[],first:'Proof'})
  assert.ok(rows.some(r=>r.text===text))
  assert.ok(!rows.some(r=>r.text==='Proof'||r.text.includes('Private')))
  const plan={action:'answer',ids:[1],missing:null}
  assert.equal(renderEvidence(plan,[{text:'Free repairs for one month.'}],'Are unlimited free repairs included?'),null)
  assert.equal(renderEvidence(plan,[{text:'Join our club.'}],'Is there a discount?'),null)
  assert.throws(()=>renderEvidence({...plan,ids:[8]},[{text}]))
})

test('provider fallback requires two agreeing local matches and refuses narrow margins or promises',()=>{
  const first='The entrance is behind the library.'
  const q='Where do we enter the building?'
  const ranking=[{row:{text:first},score:.88},{row:{text:'Other'},score:.78}]
  assert.equal(corroboratedPolicy(q,first,ranking),first)
  assert.equal(corroboratedPolicy(q,'Unrelated text.',ranking),null)
  assert.equal(corroboratedPolicy('Is admission free?',first,ranking),null)
  ranking[1].score=.865
  assert.equal(corroboratedPolicy(q,first,ranking),null)
})

test('budget, ordinals, additions and new published rates use only current evidence',async()=>{
  let memory
  async function ask(question,price=110,published=true) {
    const result=await businessTurn({question,memory,faqs:[],sources:[{published,publishedContent:menu(price)}],getItems:async()=>[]})
    memory=result?.context
    return result?.answer || ''
  }
  assert.doesNotMatch(await ask('I need something for hiking under ₹200'),/Beta/)
  assert.doesNotMatch(await ask('What about for hiking instead?'),/Beta/)
  assert.match(await ask('My budget is ₹200'),/Beta/)
  assert.match(await ask('How much for 2 days of the second one?'),/₹400/)
  assert.match(await ask('And 3 more?'),/₹1,000/)
  assert.match(await ask('2 days of Alpha'),/₹220/)
  assert.match(await ask('Add 2 more',120),/₹480/)
  assert.doesNotMatch(await ask('Add 2 more',120,false),/₹/)
  assert.match(await ask('And 2 more?'),/Which item/)
})

test('bounded selector cache and provider cooldown isolate shop, model, evidence and surface',async()=>{
  const id=randomBytes(12).toString('hex')
  const trace={}
  const model={withStructuredOutput(){return {async invoke(){throw Object.assign(Error('test'),{status:429})}}}}
  const wrap=(shop=id,surface='widget',version='v1')=>chatUsage(shop,surface,trace,version).wrap(model)
  const rows=[{text:'Approved'}]
  const selector=wrap()
  const key=selector.planKey('question',rows)
  selector.savePlan(key,[1])
  assert.deepEqual(wrap().readPlan(key).ids,[1])
  for(const other of [wrap(id,'agent'),wrap(id,'widget','v2'),wrap(randomUUID())])
    assert.equal(other.readPlan(other.planKey('question',rows)),null)
  assert.equal(selector.readPlan(selector.planKey('question',[{text:'Updated'}])),null)
  await assert.rejects(selector.withStructuredOutput().invoke([],{}),/test/)
  await assert.rejects(wrap().withStructuredOutput().invoke([],{}),/cooling/)
  await assert.rejects(wrap(id,'agent').withStructuredOutput().invoke([],{}),/test/)
})

test('a repeated selection re-renders current evidence and cannot cross channels or owners',async()=>{
  let calls=0
  const model={withStructuredOutput(){return {async invoke(){
    calls++
    return {action:'answer',ids:[1],missing:null}
  }}}}
  const shop=randomUUID()
  const policy='Bring your membership card.'
  async function ask(text=policy,id=shop,surface='agent') {
    const trace={}
    const agent=createOwnerAgent({
      trace,model:chatUsage(id,surface,trace,'test').wrap(model),
      getEvidence:async()=>[{text}],timezone:'UTC',
    })
    const answer=await agent.invoke('Which documents should I bring?')
    assert.equal(answer.answer,text)
  }
  await ask()
  await ask()
  assert.equal(calls,1)
  await ask('Bring a copy of your ticket.')
  await ask(policy,shop,'widget')
  await ask(policy,randomUUID())
  assert.equal(calls,4)
})

test('concurrent chat requests with identical conversation IDs stay isolated by shop and surface',async()=>{
  Object.assign(process.env,{SHOPREPLY_AGENT_ENABLED:'true',SHOPREPLY_PUBLIC_AGENT_ENABLED:'true',
    SHOPREPLY_AGENT_GEMINI_API_KEY:'disabled-test',SHOPREPLY_WIDGET_DAILY_CALLS:'0',SHOPREPLY_PREVIEW_DAILY_CALLS:'0'})
  async function setup(price){
    const {client,headers}=await owner()
    const {source}=(await client.post('/api/knowledge-sources').set(headers).send({title:'Rates',content:menu(price)}).expect(201)).body
    await client.patch('/api/knowledge-sources/'+source.id+'/publication').set(headers).send({published:true}).expect(200)
    const {widget}=(await client.put('/api/widget').set(headers).send({enabled:true,widgetAgentEnabled:true,
      callbackRequestsEnabled:true,faqIndexes:[0]}).expect(200)).body
    const url='/api/public/widgets/'+widget.publicWidgetId+'/chat'
    const visit=async(agent,question,chatId)=>{
      const req=agent ? client.post('/api/chat/preview').set(headers):request(app).post(url)
      return (await req.send({question,chatId,agentMode:true}).expect(200)).body.answer
    }
    return {visit,price}
  }
  const shops=[await setup(101),await setup(122)]
  const chatId=randomBytes(16).toString('hex')
  await Promise.all(shops.flatMap(({visit,price})=>[true,false].map(async agent=>{
    const n=agent?2:4
    assert.ok((await visit(agent,n+' days of Alpha',chatId)).includes('₹'+n*price))
    assert.ok((await visit(agent,'And 1 more?',chatId)).includes('₹'+(n+1)*price))
  })))
})

