import {test} from 'node:test'
import assert from 'node:assert/strict'
import {businessTurn} from '../src/services/businessReasoning.js'
import {budgetPaise} from '../src/services/budgetAdvice.js'
import {createOwnerAgent} from '../src/services/ownerAgent.js'
import {matchingTopic,policyConflict} from '../src/services/policySearch.js'
import {mixedQuestion} from '../src/services/mixedChat.js'
import {localizedEstimate} from '../src/services/estimateLanguage.js'
import {shops, conversations} from '../scripts/phase12/cases.js'
import {policyQuestion} from '../src/services/previewReasoning.js'

const published=publishedContent=>({published:true,publishedContent,content:'Unapproved rate is ₹11.'})
const rate=(price=105,unit='m')=>published('Item | Common uses | Price (INR/m) | Min. ('+unit+')\nPolyester | Sportswear, Uniforms | '+price+' | 1000')
const ask=(question,memory,sources=[rate()],extras={})=>businessTurn({
  question,memory,sources,faqs:[],getItems:async()=>[],...extras,
})

test('total budget respects minimums, paise, Indian grouping and changing the budget in context',async()=>{
  assert.equal(budgetPaise('₹1.25 lakh'),12500000)
  assert.equal(budgetPaise('1,50,000.50'),15000050)
  for(const invalid of ['100.001','100,12','1e5','-5','1.5.0','0','1000000000 crore']) assert.equal(budgetPaise(invalid),null)
  const a=await ask('I have ₹50,000. What fabric would you recommend for school uniforms?')
  assert.match(a.answer,/broader use/)
  assert.match(a.answer,/1,000 metres \(₹1,05,000\)/)
  assert.match(a.answer,/exceeds the budget by ₹55,000/)
  assert.equal(a.context.purpose,'uniforms')
  assert.doesNotMatch(JSON.stringify(a.context),/school|₹|recommend|price|amount/)
  const b=await ask('What if I increase my budget to 1.5 lakh?',a.context)
  assert.match(b.answer,/1,428 metres for ₹1,49,940/)
  assert.match(b.answer,/broader use/)
  const c=await ask('What if I double it?',b.context,[rate(120)])
  assert.match(c.answer,/2,500 metres for ₹3,00,000/)
  assert.doesNotMatch(c.answer,/₹105/)
  assert.doesNotMatch((await ask('What if I double it?',b.context,[])).answer,/₹/)
})

test('no claims on ambiguous units, conflicting tables, conflicting catalogue or unlisted use',async()=>{
  const q='I have ₹1 lakh. What would you recommend for uniforms?'
  for(const sources of [[rate(120,'kg')],[rate(),rate(110)],[{...rate(),published:false}],
    [rate(),published('Polyester costs ₹115.')]]) {
    assert.doesNotMatch((await ask(q,null,sources)).answer,/₹/)
  }
  const other=await ask(q,null,[rate()],{getItems:async()=>[{name:'Polyester',pricePaise:10500}]})
  assert.doesNotMatch(other.answer,/₹/)
  const unknown=await ask('I have ₹500. What would you recommend for testing?')
  assert.match(unknown.answer,/Which item/)
  assert.equal(unknown.context,undefined)
})

test('combine independent catalogue, FAQ and PDF facts without guessing a missing price',async()=>{
  const question='How much for 8 metres of Polyester and how much is gift wrap and where is pickup?'
  const extras={faqs:[{question:'Where is pickup?',answer:'South counter.'}],getItems:async()=>[{name:'Gift wrap',pricePaise:10750}]}
  const verified=await ask(question,null,[rate()],extras)
  assert.match(verified.answer,/₹840.*Gift wrap — ₹107.50.*South counter/s)
  assert.doesNotMatch(verified.answer,/₹11\b/)
  const partial=await ask(question,null,[rate()],{...extras,getItems:async()=>[]})
  assert.equal(partial.partial,true)
  assert.equal(partial.handoffOffered,true)
  assert.match(partial.answer,/₹840.*South counter/s)
  assert.doesNotMatch(partial.answer,/₹107/)
})

test('FAQ matching preserves measurements and product variants across polite framing',()=>{
  const q=[{question:'Could you please tell me whether a 12" screen fits the travel case?',answer:'Yes.'}]
  assert.equal(matchingTopic('Does a 12" screen fit the travel case?',q),null)
  assert.equal(matchingTopic('A 12" screen fits the travel case?',q),'Yes.')
  assert.equal(matchingTopic('Hello, does the green case support a shoulder strap?',[
    {question:'Could you please tell me hello, does the green case support a shoulder strap?',answer:'Yes.'}
  ]),'Yes.')
  assert.equal(matchingTopic("A 12' screen fits the travel case?",q),null)
  assert.equal(matchingTopic('A 12" curved screen fits the travel case?',q),null)
  assert.equal(matchingTopic('A 12" screen does not fit the travel case?',q),null)
})

test('contradictory policy sentences are ineligible, unrelated subjects and drafts stay out',()=>{
  const p='Dogs are allowed in the garden.'
  assert.ok(policyConflict(p,[published('Dogs are not allowed in the garden.')],[]))
  assert.ok(policyConflict(p,[published('Dogs are prohibited in the garden.')],[]))
  assert.equal(policyConflict(p,[published('Cats are not allowed in the garden.'),{published:false,publishedContent:'Dogs are not allowed in the garden.'}],[]),false)
  assert.ok(policyConflict('Keep receipts for 45 days.',[],[{answer:'Keep receipts for 30 days.'}]))
  assert.equal(policyConflict('Keep receipts for 45 days.',[],[{answer:'Keep receipts for 45 days.'}]),false)
})

test('physical preparation questions reach prose policies without swallowing prices and mixed requests',()=>{
  assert.equal(policyQuestion('How much clearance should we leave for the stand?'),true)
  assert.equal(policyQuestion('Do I need to bring my own pencils?'),true)
  assert.equal(policyQuestion('How much extra border should I leave for trimming?'),true)
  for (const q of ['How much is gift wrap?', 'How much extra space should I leave and what is the fee?',
    'How much room should I leave in my budget?', 'Do I need to bring ₹100?', 'Do I need to book?']) {
    assert.equal(policyQuestion(q),false)
  }
})

test('a compact policy request can use only one validated ID from this turn',async()=>{
  const text='Send the file as a PDF.'
  async function run(choice, direct=false, question='Which file format is required?') {
    let calls=0
    const trace={}
    const agent=createOwnerAgent({trace,timezone:'UTC',getEvidence:async()=>{
      trace.compactPolicy=true
      trace.directPolicy=direct
      return [{text}]
    },model:{withStructuredOutput(){return {async invoke(messages) {
      calls++
      assert.deepEqual(JSON.parse(messages.at(-1).content),{question,passages:[[1,text]]})
      return choice
    }}}}})
    const result=await agent.invoke(question)
    return {calls,result,trace}
  }
  const local=await run(null,true)
  assert.equal(local.calls,0)
  assert.equal(local.trace.retrieval,'verified_policy')
  assert.equal(local.result.answer,text)
  const selected=await run({id:1})
  assert.equal(selected.calls,1)
  assert.equal(selected.result.answer,text)
  assert.equal((await run({id:0})).result.handoffOffered,true)
  assert.equal((await run({id:1},false,'How long is the file retained?')).result.handoffOffered,true)
  for(const invalid of [{id:2},{id:1,answer:'Made up'}, {id:'1'},{id:9}]){
    await assert.rejects(run(invalid))
  }
})

test('all new estimate fixtures agree with independent expected amounts and localized labels',async()=>{
  let count=0
  for(const s of shops) {
    const table=['Item | Common uses | Min. ('+s.unit+') | Rate (INR/'+s.unit+')',...s.rows.map(([x,p,u,m])=>[x,u,m,p].join(' | '))]
    const sources=[published(table.join('\n')),published(s.location)]
    let memory
    for(const [kind,input,,grade] of conversations(s).at(-1)){
      const {question,language}=mixedQuestion(input)
      const result=await ask(question,memory,sources,{faqs:[{question:s.faq[0],answer:s.faq[1]}],
        getItems:async()=>[{name:'Gift wrap',pricePaise:100*s.extra,type:'service'}]})
      memory=result?.context
      assert.ok(grade(localizedEstimate(result.answer,language)),s.sector+' / '+kind)
      count++
    }
  }
  assert.equal(count,360)
})
