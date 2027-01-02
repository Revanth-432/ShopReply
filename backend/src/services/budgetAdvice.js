import { itemKey, simplePrice } from './businessFacts.js'
import { tableEvidence } from './priceTables.js'
import { formatCataloguePrice } from './catalogue.js'

// Total spend and a unit-price filter have different meanings. Only enter
// this path for an explicit total, or a revision of such a conversation.
const money = /^(?:₹|inr\s*|rs\.?\s*)?\s*(\d+|\d{1,3}(?:,\d{2,3})*,\d{3})(?:\.(\d{1,2}))?\s*(k|thousand|lakhs?|crores?)?$/i

export function budgetPaise(value) {
  const m = money.exec(value.trim().toLowerCase())
  if (!m || m[1].length > 15) return null
  const scale = m[3]?.startsWith('lakh') ? 100000 : m[3]?.startsWith('crore') ? 10000000 : m[3] ? 1000 : 1
  const amount = (Number(m[1].replaceAll(',', '')) * 100 + Number((m[2] || '').padEnd(2,'0'))) * scale
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null
}

function request(q, memory) {
  const initial = /^(?:i have|i can spend|my (?:total )?budget is|with (?:a )?(?:total )?budget of) (.{1,32}?)[.,:;]?\s+(?:(?:what|which)(?: [\p{L}-]+){0,3} (?:do|would|can) you (?:recommend|suggest)|(?:please )?(?:recommend|suggest)(?: something)?|what can i get) for (.{2,96})$/u.exec(q)
  if (initial) return { limit:budgetPaise(initial[1]), use:initial[2] }
  const total = /^(?:what (?:would|do) you recommend|suggest something|show me options) for (.{2,96}?) (?:with (?:a )?total budget of|for up to|for a total of) (.{1,32})$/.exec(q)
  if (total) return { limit:budgetPaise(total[2]), use:total[1] }
  if (!memory?.totalBudget || !memory.purpose) return null
  const revision = /^(?:(?:what if i )?(?:raise|increase|lower|reduce|change|cut|double) (?:my |the )?budget to|(?:what|how) about|i can spend|my (?:new )?budget is|i have) (.{1,32})$/.exec(q)
  if (revision && /\d/.test(revision[1])) return {limit:budgetPaise(revision[1]), use:memory.purpose}
  if (/^(?:what if i )?double (?:it|my budget|the budget)$/.test(q)) {
    return {limit:memory.ceiling * 2, use:memory.purpose}
  }
  return null
}

const clarify = {answer:'I can’t verify the total for that request. Which item, unit and total budget should I use?'}
const uses = row => row.uses?.toLowerCase().split(/\s*[,;]\s*/) || []

export async function budgetAdvice(q, memory, sources, faqs, getItems) {
  const input = request(q,memory)
  if (!input) return null
  const {limit,use} = input
  if (!limit || !Number.isSafeInteger(limit)) return clarify
  const rows = new Map()
  const candidates = new Set()
  const related = new Set()
  for (const source of sources) {
    if (!source.published) continue
    for (const row of tableEvidence(source.publishedContent)) {
      const key = itemKey(row.name)
      rows.set(key,rows.has(key) && rows.get(key)?.text !== row.text ? null : row)
      for (const label of uses(row)) {
        if (label === use) candidates.add(key)
        else if (label.length >= 4 && use.endsWith(' '+label)) related.add(label)
      }
    }
  }
  // A broader category is a suggestion to check, never proof of a fit.
  const indirect = !candidates.size && related.size === 1
  const label = indirect ? [...related][0] : use
  if (indirect) for (const [key,row] of rows) {
    if (!row) return clarify
    if (uses(row).includes(label)) candidates.add(key)
  }
  if (!candidates.size || label.length > 96 || candidates.size > 48) return clarify
  const relevant = [...candidates].map(k => rows.get(k))
  if (relevant.some(r=>!r || !r.per || !r.amount || r.per !== relevant[0].per ||
    r.rawMinimum && !r.min || r.scope)) return clarify
  // A catalogue listing or independent FAQ cannot silently change the
  // meaning or rate on the price sheet.
  const independent = [...await getItems(), ...faqs.map(f=>simplePrice(f.answer,f.question)).filter(Boolean)]
  for (const source of sources) {
    if (!source.published) continue
    for (const line of source.publishedContent.split(/\r?\n/)) {
      if (/[|\t]/.test(line)) continue
      const value=simplePrice(line)
      if (value) independent.push(value)
    }
  }
  for (const entry of independent) {
    const key = itemKey(entry.name)
    if (!candidates.has(key)) continue
    const row = rows.get(key)
    if (!row || row.per !== 'piece' || Math.round(row.amount*100) !== (entry.pricePaise ?? entry.paise)) return clarify
  }
  const options = relevant.map(row=>{
    const price = Math.round(row.amount*100)
    const count = Math.floor(limit/price)
    const minimum = row.min ? row.quote(row.min).total : null
    return {row,price,count,minimum, fits:count>=Number(row.min || 1)}
  })
  if (options.some(o=>o.count > 1000000 || o.minimum > BigInt(Number.MAX_SAFE_INTEGER))) return clarify
  options.sort((a,b)=>Number(b.fits)-Number(a.fits) || a.price-b.price)
  const best = options.slice(0,3)
  const details = best.map(({row,price,count,minimum,fits})=>{
    const unit = n => Number(n).toLocaleString('en-IN')+' '+row.per+(Number(n)===1 || row.per==='kg'?'':'s')
    const minimumText = minimum ? ' The minimum is '+unit(row.min)+' ('+formatCataloguePrice(Number(minimum))+').' : ''
    const calculation = fits ? ' The budget covers up to '+unit(count)+' for '+formatCataloguePrice(count*price)+' before extra charges.' :
      minimum && minimum > BigInt(limit) ? ' That exceeds the budget by '+formatCataloguePrice(Number(minimum)-limit)+'.' :
      ' This budget does not cover a whole order.'
    return row.name+' — '+formatCataloguePrice(price)+' per '+row.per+'.'+minimumText+calculation
  })
  const needsCheck = indirect || Boolean(memory?.indirect && use===memory.purpose)
  const heading = needsCheck ? 'The price sheet lists '+label+'. Please check whether that broader use meets your specific needs.' :
    'For '+label+', with a total budget of '+formatCataloguePrice(limit)+':'
  const notes = [...new Set(best.map(({row})=>row.quote('1').note).filter(Boolean))]
  return {
    answer:[heading,...details,...notes].join('\n'),
    context:{purpose:label,ceiling:limit,totalBudget:true,indirect:needsCheck,
      references:best.map(({row,count,fits})=>({name:row.name,per:row.per,...(fits && {quantity:String(count)})})),
      focus:best.length===1?0:undefined},
  }
}
