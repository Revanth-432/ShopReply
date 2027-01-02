import test from 'node:test'
import assert from 'node:assert/strict'
import { businessTurn } from '../src/services/businessReasoning.js'
import { mixedQuestion } from '../src/services/mixedChat.js'
import { collectEvidence, renderEvidence } from '../src/services/previewReasoning.js'

test('time questions include relevant policy candidates and cannot be answered by a unit rate alone',()=>{
  const question='How long before I get my equipment back?'
  const sources=[...rates(),{published:true,publishedContent:'Equipment maintenance takes four days.'},
    {published:false,publishedContent:'Confidential repair time is 20 days.'}]
  const rows=collectEvidence({faqs:[],sources,items:[],queries:[question]})
  assert.ok(rows.some(row=>row.text.includes('four days')))
  assert.ok(!rows.some(row=>row.text.includes('Confidential')))
  const candidates=[]
  collectEvidence({faqs:[],sources,items:[],queries:['When will my desk be ready?'],candidates})
  assert.ok(!candidates.some(row=>row.amount != null))
  assert.ok(collectEvidence({faqs:[],sources,items:[],queries:['Desk price and when will it be ready?']})
    .some(row=>row.amount===610))
  assert.equal(renderEvidence({action:'answer',ids:[1],missing:null},
    [{name:'Desk',text:'Desk — ₹610 per day',amount:610}],question),null)
})

const rates = (low=205,high=610,unit='day') =>
  [{ published:true, publishedContent:'Name | Rate (INR/'+unit+')\nTable and chair | '+low+'\nDesk | '+high }]

test('permission questions can retrieve a restriction without any literal term overlap',()=>{
  const rows=collectEvidence({faqs:[],items:[],queries:['Can my puppy stay with me?'],
    sources:[{published:true,publishedContent:'Only assistance dogs are allowed.'},
      {published:false,publishedContent:'All animals are permitted.'}]})
  assert.deepEqual(rows.map(row=>row.text),['Only assistance dogs are allowed.'])
})
const ask = (question,memory,sources=rates()) =>
  businessTurn({question,memory,sources,faqs:[],getItems:async()=>[]})

test('corrections keep the most recent item and unit and reread the current rate',async()=>{
  const first=await ask('Can you give me a quote for 3 days of Table and chair?')
  assert.match(first.answer,/3 days.*₹615/)
  const corrected=await ask('Actually, make that 5 instead.',first.context,rates(220))
  assert.match(corrected.answer,/5 days.*₹1,100/)
  const second=await ask('2 days of Desk',corrected.context)
  assert.match((await ask('Sorry, I meant 4 days.',second.context)).answer,/Desk.*4 days.*₹2,440/)
  assert.doesNotMatch((await ask('Make it 5 instead',second.context,[])).answer,/₹/)
  assert.doesNotMatch((await ask('Make it 5 instead',second.context,rates(20,30,'hour'))).answer,/₹/)
  assert.match((await ask('And 4 more?')).answer,/Which item/)
})

test('comparisons and baskets preserve full names and reject tied or missing rates',async()=>{
  const pair=await ask('Which is cheaper, Table and chair or Desk?')
  assert.match(pair.answer,/Table and chair costs ₹405 less/)
  const query='How much for the cheaper one for 6 days?'
  assert.match((await ask(query,pair.context)).answer,/Table and chair.*₹1,230/)
  assert.match((await ask(query,pair.context,rates(500,300))).answer,/Desk.*₹1,800/)
  assert.doesNotMatch((await ask(query,pair.context,rates(200,200))).answer,/₹/)
  assert.doesNotMatch((await ask(query,pair.context,[]))?.answer || '',/₹/)
  assert.match((await ask('2 days of Table and chair plus 3 days of Desk')).answer,/Combined base estimate: ₹2,240/)
  assert.match((await ask('2 days of Desk and three days of Table and chair')).answer,/Combined base estimate: ₹1,835/)
})

test('a mixed-language price request can contain the English word band',()=>{
  assert.equal(mixedQuestion('Band room entha?').question,'How much is band room?')
  assert.equal(mixedQuestion('Band practice ka rate kitna hai?').question,'How much is band practice?')
  assert.match(mixedQuestion('Dukaan kab band hai?').question,/hours|close/i)
})

