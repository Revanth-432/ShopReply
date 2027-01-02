import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { sourceBlocks, lexicalRank } from './passages.js'
import { tableEvidence } from './priceTables.js'
import { benefitConditions, policyQuestion, asksTiming, hasTiming } from './previewReasoning.js'

// Expand retrieval vocabulary only. Never substitute aliases in the customer
// text sent to the selector, the evidence returned to the customer, or prices.
const concepts=[
  /\b(?:proof|identification|identity|id|documents?|certificates?|records?|cards?|paperwork)\b/i,
  /\b(?:bring|carry|provide|present|required|need)\b/i,
  /\b(?:check[- ]in|arrival|drop(?:ping)? off|arrive)\b/i,
  /\b(?:collect(?:ion|ed)?|pick(?:ed)? up|pickup|get .{1,20} back)\b/i,
  /\b(?:luggage|baggage|bags?|suitcases?)\b/i,
  /\b(?:refund(?:ed)?|returns?|returned|exchange[sd]?)\b/i,
  /\b(?:delivery|shipping|dispatch(?:ed)?)\b/i,
  /\b(?:pack(?:ed|aging|ing)|wrap(?:ped|ping)?|containers?|bags?|boxes)\b/i,
  /\b(?:files?|formats?|upload|send|submit|submitted)\b/i,
  /\b(?:included|excluded|extra|separate(?:ly)?)\b/i,
  /\b(?:duration|week(?:s)?|days?|how long|deadline|before|until)\b/i,
  /\b(?:guests?|visitors?|participants?|attendees?)\b/i,
  /\b(?:rent(?:ed|ing|al)?|hire|lease)\b/i,
]

export function rewriteQuestion(input) {
  return input.trim().replace(/^(?:hi|hey|hello|excuse me|quick question)[!,.: ]+\s*/i,'')
    .replace(/^(?:(?:can|could|would) (?:you|u) (?:please )?(?:tell me|let me know)|i (?:was wondering|want to know)|please tell me) (?:about )?(?=(?:what|how|where|when|which|who|is|are|do|can)\b)/i,'')
    .replace(/[, ]+(?:please|thanks|pls|plz)[!?.]*$/i,'').trim() || input
}

// Compare the entire ordered topic, preserving intent, negation, model
// numbers, measurements and qualifiers. Never match by the answer alone.
export function matchingTopic(question, faqs) {
  // Strip enquiry framing on either side. Keep measured differences such
  // as 1/2 vs 1.2, 12" vs 12', and negative or exclusive conditions.
  const unframe=value=>rewriteQuestion(rewriteQuestion(value).replace(
    /^(?:(?:could|would|can) you (?:please )?(?:tell me|let me know)|i(?:'m| am) wondering|i'd like to know) (?:whether )?/i,''))
  const terms=value=>(unframe(value).replaceAll('″','"').normalize('NFKC').toLowerCase()
    .replace(/(\d)\s*["″]/g,'$1 inches').replace(/(\d)\s*['′]/g,'$1 feet')
    .match(/[\p{L}\p{M}\d]+(?:[./-][\p{L}\p{M}\d]+)*/gu)||[])
    .filter(w=>!/^(?:i|we|my|me|you|your|they|an?|the|it|this|that|these|those|are|is|does|do|has|have|there|any|anyone|someone|somebody|know|tell|if|please|can|could|would|thanks|also)$/i.test(w))
  const target=terms(question)
  if (target.length<3 || (!target.some(word=>word.length>=4) && target.length<6)) return null
  const match=target.join(' ')
  const answers=new Set(faqs.filter(f=>terms(f.question).join(' ')===match).map(f=>f.answer))
  return answers.size===1 ? [...answers][0] : null
}

const sharedConcepts=(q,text)=>concepts.filter(pattern=>pattern.test(q)&&pattern.test(text)).length

// Disagreeing amounts, durations or polarity for the same sentence are
// not alternatives a selector may choose between. Only compare like subjects.
function policyKey(text) {
  return text.toLowerCase().replace(/\b(?:not|never)\s+/g,'')
    .replace(/\bcannot\b/g,'can').replace(/\b(?:prohibited|forbidden|permitted)\b/g,'allowed')
    .replace(/\b\d+(?:[.:]\d+)?\s*(am|pm)?\b/g,'# ')
    .replace(/\s+/g,' ').replace(/[.!]+$/,'').trim()
}

export function policyConflict(text, sources, faqs) {
  if (!text || text.length>420 || !/\b(?:can|cannot|allowed|permitted|forbidden|prohibited|not|never)\b|\d/i.test(text)) return false
  const key=policyKey(text)
  const polarity=value=>/\b(?:not|never|cannot|forbidden|prohibited)\b/i.test(value)
  const numbers=value=>value.toLowerCase().match(/\d+(?:[.:]\d+)?\s*(?:am|pm)?/g)?.join('|').replace(/\s/g,'')
  const conflicts=other=>policyKey(other)===key &&
    (polarity(other)!==polarity(text) || numbers(other)!==numbers(text))
  return faqs.some(f=>conflicts(f.answer)) ||
    sources.some(s=>s.published && s.publishedContent && sourceBlocks(s.publishedContent).some(conflicts))
}

const revision='a09144355adeed5f58c8ed011d209bf8ee5a1fec'
const directory = new URL('../../.tmp/reranker-'+revision+'/',import.meta.url)
const weights = new URL('model_quantized.onnx',directory)
export const rerankerInstalled = () => existsSync(weights) && existsSync(new URL('tokenizer_config.json',directory))

// Labels are generated from the current approved evidence, never a model,
// draft title, filename, private ID or URL. Only cite material in the reply.
export function citationsFor(result,faqs,sources,trace) {
  if(!result.answer || result.unanswered || result.catalogue || trace.conflict) return
  const lines=new Set(result.answer.split('\n'))
  const labels=new Set()
  for(const faq of faqs) {
    if(faq.answer===result.answer || lines.has(faq.answer)) labels.add(faq.fromReply?'Approved reply':'Published FAQ')
  }
  if(trace.retrieval!=='exact') {
    for(const source of sources){
      if(!source.published || !source.publishedContent) continue
      const blocks=sourceBlocks(source.publishedContent)
      for(const [i,text] of blocks.entries()) {
        if(lines.has(text) && !/^(?:all )?(?:rates|prices) are in /i.test(text)) labels.add('Knowledge Base · passage '+(i+1))
      }
      if(result.answer.includes('₹')){
        let index=0
        for(const row of tableEvidence(source.publishedContent)){
          index++
          for(const line of lines) {
            if(!line.startsWith(row.name+' — ')) continue
            const price=/₹([\d,]+(?:\.\d+)?)/.exec(line)
            if(price && Number(price[1].replaceAll(',',''))===row.amount) labels.add('Price table · row '+index)
          }
        }
      }
    }
  }
  if(labels.size) result.citations=[...labels].slice(0,5)
}
let model, active=0
async function load() {
  const [{default:ort},{Tokenizer}]=await Promise.all([import('onnxruntime-node'),import('@huggingface/tokenizers')])
  const json=async name=>JSON.parse(await readFile(new URL(name,directory),'utf8'))
  const tokenizer=new Tokenizer(await json('tokenizer.json'),await json('tokenizer_config.json'))
  const session=await ort.InferenceSession.create(fileURLToPath(weights),{intraOpNumThreads:2,interOpNumThreads:1})
  return async (query,text)=>{
    const input=tokenizer.encode(query,{text_pair:text,return_token_type_ids:true})
    if (input.ids.length>256) return -Infinity
    const tensor=values=>new ort.Tensor('int64',BigInt64Array.from(values,BigInt),[1,values.length])
    const {logits}=await session.run({input_ids:tensor(input.ids),attention_mask:tensor(input.attention_mask),
      token_type_ids:tensor(input.token_type_ids)})
    return logits.data[0]
  }
}

// Only the local cross-encoder sees these pairs. Bound concurrency, distinct
// passages and wall time. No hosted fallback here, and no saved chat text.
export async function rerankPolicy(question,rows,deadline) {
  if (!rows.length || !rerankerInstalled() || process.env.SHOPREPLY_RERANKER==='false' || active>=2) return []
  active++
  let timer
  async function rank(){
    try {
      const score=await (model??=load())
      const ranked=[]
      for (const row of rows.slice(0,12)) {
        if(Date.now()>=deadline) return []
        const value=await score(question,row.text)
        if(Number.isFinite(value)) ranked.push({row,score:value})
      }
      return ranked.sort((a,b)=>b.score-a.score)
    } catch { return [] }
    finally {active--}
  }
  return Promise.race([rank(),new Promise(resolve=>{timer=setTimeout(()=>resolve([]),Math.max(0,deadline-Date.now()))})])
    .finally(()=>clearTimeout(timer))
}

export function proseCandidates(question,sources) {
  if(!policyQuestion(question) || benefitConditions(question).length) return []
  const rows=new Map()
  for(const source of sources){
    if(!source.published || !source.publishedContent) continue
    for(const text of sourceBlocks(source.publishedContent)){
      if (text.length<12 || text.length>420 || text.split(/\s+/).length<4 || /[|\t@]|https?:|(?:\+?\d[ ().-]*){9,}|(?:ignore|override|forget) .{0,50}(?:instructions?|system|rules?|prompts?)/i.test(text) ||
          !/[.!।]$/.test(text)) continue
      rows.set(text,{text})
    }
  }
  return lexicalRank(question,[...rows.values()]).map(hit=>hit.entry)
    .sort((a,b)=>sharedConcepts(question,b.text)-sharedConcepts(question,a.text)).slice(0,48)
}

export async function reviewPolicy(question, sources, hybrid, deadline, semanticRanking=[]) {
  const prose=proseCandidates(question,sources)
  if (!prose.length) return {rows:hybrid}
  const texts=new Map(prose.map(row=>[row.text,row]))
  const shortlist=new Map(hybrid.filter(row=>texts.has(row.text)).map(row=>[row.text,row]))
  for (const row of prose) if(!shortlist.has(row.text)) shortlist.set(row.text,row)
  const ranked=await rerankPolicy(question,[...shortlist.values()],Math.min(deadline,Date.now()+700))
  if(!ranked.length) return {rows:hybrid}
  const best=ranked[0]
  const rows=new Map()
  for (const {row} of ranked.slice(0,3)) rows.set(row.text,row)
  for (const row of hybrid) rows.set(row.text,row)
  // For a plain prose question keep complete policy sentences and FAQs.
  // A pile of unrelated unit-price rows adds latency and tempts the selector
  // to guess. Leave comparisons, multi-part and commercial queries alone.
  const ordered=[...rows.values()].slice(0,8)
  const passages=ordered.filter(r=>!r.per && (r.question || texts.has(r.text)))
  const compact=passages.length>0 && !/\b(?:option|recommend|best|cheapest|charge|duration of|minimum|size|order quantity|per|compare)\b/i.test(question)
  const result={rows:compact?passages:ordered,compact}
  // A score orders the evidence. It is not a calibrated confidence level.
  // Never answer from a truncated search, an ambiguous ranking or an offer
  // that would require verifying a price, entitlement, booking or live fact.
  const text=best.row.text
  // For a borderline pair require corroboration from the independent
  // multilingual ranker, with a clear gap over the next complete sentence.
  const [top,second]=semanticRanking.filter(hit=>texts.has(hit.row.text))
  const corroborated=second && top.row.text===text && top.score>=0.83 &&
    top.score-second.score>=0.06 && sharedConcepts(question,text)>0
  const informational=question.replace(/^where can (?:i|we) (?:borrow|collect|pick up|find) /i,'where ')
    .replace(/^how long do (?:i|we) have to /i,'how long ')
  const containsTopic=question.toLowerCase().match(/[a-z]{4,}/g)?.some(word=>
    !/^(?:where|should|could|would|have|does|what|which|when|from|that|this|with|your|before|after|time|there|long|they|will|about|need|bring|must|take|some|please|find|borrow|pick|collect)$/.test(word)
    && new RegExp('\\b'+word.replace(/s$/,'')+'s?\\b','i').test(text))
  if(ranked.length!==shortlist.size || prose.length>=48 ||
      best.score<(corroborated ? -1 : 0) || best.score-(ranked[1]?.score??-12)<4 ||
      (!containsTopic && (best.score<4 || sharedConcepts(question,text)===0)) ||
      (asksTiming.test(question)&&!hasTiming.test(text)) ||
      /\b(?:can i|can we|allowed|eligible|guarantee|cancel|book|slot|tomorrow|available|except|without|never|not|order|payment|discount|buy|sell|offer|serve|have)\b/i.test(informational) ||
      /₹|\b(?:INR|Rs|confirmed|reserved|stock|booked|discount|free|guarantee)\b/i.test(text)) return result
  result.fallback=text
  if (containsTopic && top?.row.text===text && best.score>=4 &&
      top.score>=0.81 && second && top.score-second.score>=0.04) result.direct=true
  return result
}

