import { readFile } from 'node:fs/promises'
import { shops } from './cases.js'
import { collectEvidence, renderEvidence } from '../../src/services/previewReasoning.js'
import { answerFromPublishedShop } from '../../src/services/knowledgeSearch.js'
import { hybridEvidence } from '../../src/services/multilingualSearch.js'

// Test the evidence boundary independently of any hosted provider. A known
// correct selector index tests the renderer, not the model's ability to pick it.
const dir=new URL('../../.tmp/phase10/',import.meta.url)
let hits=0, rendered=0
for (const shop of shops) {
  const prefix=shop.sector.replaceAll(' ','-')
  const sources=await Promise.all(['rates','policies'].map(async type=>{
    const text=await readFile(new URL('offline-'+prefix+'-'+type+'.txt',dir),'utf8')
    return {published:true,publishedContent:text,content:'DRAFT_CANARY'}
  }))
  const faqs=[{question:shop.faq[0],answer:shop.faq[1]}]
  const first=await answerFromPublishedShop(shop.ask,faqs,sources,{trace:{}})
  const candidates=[]
  const lexical=collectEvidence({faqs,sources,items:[],queries:[shop.ask],first,candidates})
  const rows=await hybridEvidence(lexical,candidates,shop.ask,{deadline:Date.now()+5000,trace:{}})
  if(rows.length>8 || rows.some(row=>row.text.includes('DRAFT_CANARY'))) throw Error('Invalid evidence')
  const index=rows.findIndex(row=>row.text.includes(shop.fact))
  if(index===-1) continue
  hits++
  const reply=renderEvidence({action:'answer',ids:[index+1],missing:null},rows,shop.ask)
  if(reply?.answer.includes(shop.fact)) rendered++
}
console.log({shops:shops.length,hits,rendered})
if(rendered!==shops.length) process.exitCode=1

