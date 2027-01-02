import { canonicalUnit, quantityQuery, tableEvidence, tablePriceSubject, tableQuery } from './priceTables.js'
import { formatCataloguePrice, resolveCatalogueBudget } from './catalogue.js'
import { itemKey, simplePrice, priceSubject } from './businessFacts.js'
import { sourceBlocks } from './passages.js'
import { renderEvidence } from './previewReasoning.js'
import { publishedTextAnswer } from './knowledgeSearch.js'
import { budgetAdvice } from './budgetAdvice.js'
import { policyConflict } from './policySearch.js'

const unknown = { answer: 'I couldn’t verify every item, rate and unit. Could you check the names and quantities?', unanswered: true }
const ordinal = /^(?:(?:show|choose|use|tell me about|what about) )?(?:the )?(first|second|third|last|cheaper|cheapest|more expensive)(?: one| option)?$/
const cheaper = /^(?:which|what)(?: one)? is (?:the )?(?:cheaper|cheapest|least expensive)$/
const shipping = /^(?:(?:does|will|would) (?:this|that|it|my order) qualify for free (?:delivery|shipping)|(?:is|will) (?:delivery|shipping) (?:be )?free|what about (?:delivery|shipping))$/
const fresh = row => ({ name: row.name, per: row.per })

// Unit prices are verified afresh on every turn. Round down in integer
// paise and label this as an estimate, never a stock or delivery commitment.
function budgetIntent(q, prior) {
  q=q.replace(/(₹|inr |rs\.? )(\d{1,4}(?:\.\d{1,2})?)\s*(lakhs?|crores?|thousand|k)\b/g,
    (_,prefix,value,scale)=>prefix+Math.round(Number(value)*(scale.startsWith('lakh')?100000:scale.startsWith('crore')?10000000:1000)))
    .replace(/^i have ((?:₹|inr |rs\.? )[\d,.]+)[.,] (how (?:much|many).+can i (?:get|afford|buy|order|rent|hire))$/,'$2 for $1')
  const how = /^how (?:much|many)(?: (?:whole )?([a-z]+) of)?(?: (.+?))? can i (?:afford|get|buy|order|rent|hire|book) (?:with|for|on|under|within|up to) (?:a budget of )?(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)$/.exec(q)
  const change = prior && /^(?:what if i (?:increase|raise|reduce|change) (?:my |the )?budget to|(?:what|how) about (?:a budget of )?|my budget is|i have)\s*(?:₹|inr|rs\.?)\s*([\d,]+(?:\.\d{1,2})?)$/.exec(q)
  if (!how && !change) return null
  const name = how?.[2]?.replace(/^(?:the |of )/,'')
  const value = how?.[3] || change[1]
  const paise = Math.round(Number(value.replaceAll(',',''))*100)
  return {
    name:!name || /^(?:it|that|this)$/.test(name) ? prior?.name : name,
    per:how?.[1] ? canonicalUnit(how[1]) : !name ? prior?.per : null,
    limit:/^(?:\d+|\d{1,3}(?:,\d{2,3})*,\d{3})(?:\.\d{1,2})?$/.test(value) &&
      Number.isSafeInteger(paise) && paise>0 ? paise - Number(/\bunder\b/.test(q)) : null,
  }
}

function budgetAnswer(row, request) {
  if (!row?.quote || !row.per || (request.per && request.per!==row.per) || request.limit===null) return unknown
  const unitPrice=Math.round(row.amount*100)
  if (unitPrice<=0) return unknown
  const count=Math.floor(request.limit/unitPrice)
  if(count>1000000) return unknown
  const description=row.name+' — ₹'+row.amount+' per '+row.per+'. '
  const context={references:[fresh(row)],focus:0}
  if(!count) return {answer:description+'That budget is below the price of one whole unit.',context}
  const quote=row.quote(String(count))
  context.references[0].quantity=String(count)
  return {answer:[description+'Whole units within budget, before any extra charges:',quote.text,quote.note].filter(Boolean).join('\n'),context}
}

// Only remember a use label that actually occurs in the published table.
// Every refinement builds a new list against current rates. No raw prompt,
// price or model-generated item is kept as a source of truth.
async function useRecommendation(q, memory, sources, getItems) {
  const refine = memory?.purpose && /^(?:(?:what|how) about |my )?(?:under|up to|within|budget is|below|at most) (?:₹|inr ?|rs\.? ?)?[\d,.]+$/i.test(q)
  const changeUse = memory?.purpose && /^(?:what|how) about for (.{2,96}?)(?: instead)?$/.exec(q)
  const match = /^(?:i (?:want|need)(?: something)?|(?:what (?:would|do) you )?recommend(?: something)?|suggest(?: something)?|show me options) for (.{2,96}?)(?: (?:under|below|up to|within|at most) (?:₹|inr ?|rs\.? ?)?[\d,.]+)?$/i.exec(q)
  if (!match && !refine && !changeUse) return null
  const budget = changeUse && memory.ceiling
    ? {amount:memory.ceiling,comparison:memory.exclusive?'under':'up_to'} : resolveCatalogueBudget(q,null)
  if (!budget && (refine || /\b(?:under|below|up to|within|at most)\s+(?:₹|inr ?|rs\.? ?)?\d/.test(q))) return unknown
  const goal = (match || changeUse)?.[1] || memory.purpose
  const all = new Map()
  const suitable = new Set()
  for (const source of sources) {
    if (!source.published) continue
    for (const row of tableEvidence(source.publishedContent)) {
      const key = itemKey(row.name)
      const previous = all.get(key)
      all.set(key,all.has(key) && previous?.text!==row.text ? null : row)
      if (row.uses?.toLowerCase().split(/\s*[,;]\s*/).includes(goal)) suitable.add(key)
    }
  }
  if (!suitable.size) return refine || changeUse ? unknown : null
  // A separately maintained catalogue may disagree with a price sheet.
  // Don't recommend an ambiguous item even if one rate fits the ceiling.
  for (const item of await getItems()) {
    const key = itemKey(item.name)
    const rate = all.get(key)
    if (suitable.has(key) && rate && (rate.per!=='piece' || Math.round(rate.amount*100)!==item.pricePaise)) return unknown
  }
  const rows = [...suitable].map(k=>all.get(k))
  if (rows.some(r=>!r || r.per!==rows[0].per)) return unknown
  const filtered = rows.filter(row=>!budget || (budget.comparison==='under' ? row.amount<budget.amount : row.amount<=budget.amount))
    .sort((a,b)=>a.amount-b.amount).slice(0,3)
  const context = {purpose:goal,ceiling:budget?.amount,exclusive:budget?.comparison==='under',
    references:filtered.map(fresh),focus:filtered.length===1?0:undefined}
  if (!filtered.length) return { answer:'None of the listed options for that use fit your budget.',context }
  return { answer:'Options for '+goal+' by listed unit price:\n'+filtered.map(row=>row.text).join('\n'),context }
}

// Only join independently answerable clauses. Never infer a relationship
// between records, or resolve pronouns by guessing which clause they refer to.
export function combinedFacts(question, faqs, sources) {
  const parts = question.split(/(?:[,?]?\s+(?:and |also |and also )|[?;]\s+)(?=(?:what|where|when|how|which|do you|can I)\b)/i)
  if (parts.length < 2 || parts.length > 3 || parts.some(p => /\b(?:it|that|this|them|its|their|book|appointment|slot|stock)\b/i.test(p))) return null
  const facts = parts.map(q => publishedTextAnswer(q, faqs, sources))
  if (facts.some(a => !a || a.length > 420 || /[|\t]/.test(a)) || new Set(facts).size !== facts.length) return null
  return facts.join('\n')
}

// When the provider is unavailable, a single explicit use label is still
// verifiable. No inferred synonyms, price ceilings, availability or promises.
export function statedUse(question, sources) {
  const match = /^(?:which|what) (?:\p{L}+ ){1,3}is (?:suitable|ideal|best suited) for ([\p{L} -]{3,64}?)(?: and (?:how much does it cost|what is its (?:price|rate)(?: per (\w+))?))?[?.!]*$/iu.exec(question)
  if (!match) return null
  const goal = match[1].trim().toLowerCase()
  const rows = sources.filter(s => s.published).flatMap(s => [...tableEvidence(s.publishedContent)])
  const found = rows.filter(row => row.uses?.toLowerCase().split(/\s*[,;]\s*/).includes(goal))
  if (found.length !== 1 || (match[2] && match[2].toLowerCase() !== found[0].per)) return null
  const row = found[0]
  if (rows.some(other => other !== row && itemKey(row.name) === itemKey(other.name))) return null
  return row.text.length <= 420 ? row.text : null
}

// One missing letter or adjacent transposition within one word only. Never
// discard an extra modifier, size or model number to force a price match.
function similarName(query, key) {
  const a = query.split(' '), b = key.split(' ')
  if (a.length !== b.length || query.length < 4 || query.length > 100) return false
  const different = a.flatMap((word, i) => word !== b[i] ? [i] : [])
  if (different.length !== 1) return false
  const x = a[different[0]], y = b[different[0]]
  if (x.length < 2 || !/^[a-z]+$/.test(x + y)) return false
  for (let i = 0; i < y.length; i++) {
    if (x === y.slice(0, i) + y.slice(i + 1)) return true
    if (i + 1 < y.length && x === y.slice(0, i) + y[i+1] + y[i] + y.slice(i+2)) return true
  }
  return false
}

export async function suggestRate(question, sources, getItems) {
  const subject = priceSubject(question)
  if (!subject) return null
  const { name, per } = tablePriceSubject(subject)
  const matches = new Map()
  function inspect(row, price) {
    const key = itemKey(row.name)
    if (key === name) return false
    if ((!per || row.per === per) && similarName(name, key)) {
      matches.set(key, matches.has(key) && matches.get(key) !== price ? null : price)
    }
    return true
  }
  for (const source of sources) {
    if (!source.published) continue
    for (const row of tableEvidence(source.publishedContent)) if (!inspect(row, row.text)) return null
  }
  for (const item of await getItems()) if (!inspect(item, item.name + ' — ' + formatCataloguePrice(item.pricePaise))) return null
  const [option] = matches.values()
  return matches.size === 1 && option ? 'Did you mean ' + option.split(' — ')[0] + '?\n' + option : null
}
const pieces = text => {
  const match = /^(\d{1,6}) (?:of )?(.+)$/.exec(text)
  return match && +match[1] > 0 ? { name: match[2], per: 'piece', quantity: match[1] } : null
}

// Preserve conditions verbatim. Only evaluate a single, standalone, unqualified rule.
function deliveryRule(sources, faqs, total, eligible) {
  const lines = [...sources.filter(s => s.published).flatMap(s => s.publishedContent.split(/\r?\n/)), ...faqs.map(f => f.answer)]
  const rules = [...new Set(lines.map(s => s.trim()).filter(s => /\b(?:shipping|delivery)\b/i.test(s)))]
  const match = rules.length === 1 && /^free (?:delivery|shipping) (?:on|for) orders (over|above|of at least|from) (?:₹|INR ?)(\d{1,8})(?:\.)?$/i.exec(rules[0])
  if (!match || !eligible) return { answer: 'I can’t verify free delivery for this estimate.', unanswered: true }
  const threshold = BigInt(match[2]) * 100n
  const meets = /over|above/i.test(match[1]) ? total > threshold : total >= threshold
  return { answer: rules[0] + '\nThis base estimate ' + (meets ? 'meets' : 'is below') + ' the delivery threshold.' }
}

// References contain only previously returned names, units and quantities.
// Resolve every rate again against the current visibility and published snapshot.
export async function businessTurn({ question, memory, faqs, sources, getItems, single=false }) {
  // A calculation can be followed by an independent published policy or
  // another question about the chosen item. Do not split baskets, promises,
  // booking intents or references with multiple possible subjects.
  if(!single && !/\b(?:appointment|book|cancel|reserve|available|stock|translate|person|owner)\b/i.test(question)) {
    const parts=question.split(/(?:[?,]?\s+and\s+|[?;]\s+)(?=(?:where|how|what|when|can i get|can you deliver)\b)/i)
    if(parts.length>=2 && parts.length<=3 && (quantityQuery(parts[0]) || budgetIntent(parts[0].toLowerCase(),null))) {
      const first=await businessTurn({question:parts[0],memory,faqs,sources,getItems,single:true})
      if(first?.context?.references?.length===1 && !first.unanswered) {
        const lines=[first.answer]
        let missing=false
        for(const part of parts.slice(1)) {
          const normalize=text=>text.toLowerCase().trim().replace(/[?!]+$/,'')
          const answers=new Set(faqs.filter(f=>normalize(f.question)===normalize(part)).map(f=>f.answer))
          if(answers.size>1) { missing=true; continue }
          const value=answers.size ? {answer:[...answers][0]} : await businessTurn({
            question:part,memory:first.context,faqs,sources,getItems,single:true,
          })
          let fact=value?.unanswered ? null : value?.answer || publishedTextAnswer(part,faqs,sources)
          const subject=!value && priceSubject(part)
          if(subject) {
            const items=(await getItems()).filter(item=>itemKey(item.name)===subject)
            if(items.length>1) { missing=true; continue }
            if(items.length===1) {
              const item=items[0]
              if(fact && simplePrice(fact,part)?.paise!==item.pricePaise) { missing=true; continue }
              fact=item.name+' — '+formatCataloguePrice(item.pricePaise)
            }
          }
          if(!fact || fact.length>420 || /[|\t]/.test(fact) || policyConflict(fact,sources,faqs)) missing=true
          else if(!lines.includes(fact)) lines.push(fact)
        }
        if(missing) lines.push('I couldn’t verify the rest of your question.')
        return {answer:lines.join('\n'), context:first.context, ...(missing && {partial:true,handoffOffered:true})}
      }
    }
  }
  let q = question.trim().toLowerCase().replace(/[?!.]+$/, '')
    .replace(/^(?:(?:actually|sorry|no),? )?(?:i meant|make (?:it|that)|change (?:it|that) to) (?=\d)/, '')
  const refs = memory?.references || []
  const advice = await budgetAdvice(q,memory,sources,faqs,getItems)
  if (advice) return advice
  let focus = memory?.focus
  const prior = refs[focus]
  const budget = budgetIntent(q, prior || (memory?.subject && {name:memory.subject}))
  if (budget && !budget.name) return {answer:'Which item should I use for that budget?'}
  const deadline = /^(?:can i (?:get|receive)|can you (?:deliver|supply)) (.+?) (?:within|in) (?:a week|one week|(\d+) days?)$/.exec(q)
  const detail = /^(?:(?:what(?:'s| is) (?:the )?)?(minimum order|minimum|moq|production time)(?: (?:for|of) (.+))?|how long does (.+) take)$/.exec(q)
  // Standalone named column queries already have an exact table reader.
  // Only resolve implicit references and new phrasing here.
  if (!single && detail?.[2] && !/^(it|that|this)$/.test(detail[2]) && tableQuery(q)?.field) return null
  const subject = deadline?.[1] || detail?.[2] || detail?.[3]
  const detailName = !subject || /^(?:it|that|this)$/.test(subject) ? prior?.name || memory?.subject : subject
  const reduce = /^(?:remove|subtract|take off) (\d{1,6})(?: from (?:it|that))?$/.exec(q)
  if (reduce) {
    if (!prior?.quantity || +prior.quantity<=+reduce[1] || !+reduce[1]) return {answer:'Which item and final quantity should I use?'}
    q=String((Math.round(+prior.quantity*1000)-Number(reduce[1])*1000)/1000)
  }
  q=q.replace(/^can i (?:order|buy|rent|hire) (?:just |only )?(?=\d)/,'')
    .replace(/^what would (.+) come to$/,'$1')
    .replace(/^how much (?:do i|would i) pay for /,'')
    .replace(/^how much (?:would|will) (.+) set me back$/,'$1')
  const recommendation=await useRecommendation(q,memory,sources,getItems)
  if (recommendation) return recommendation
  const increment = /^(?:and |add )?(\d{1,6}) more$/.exec(q)
  if (increment && (!refs[focus]?.quantity || !Number(increment[1]))) {
    return { answer: refs.length ? 'Which item and final quantity should I use for the estimate?' : 'Which item do you want a price for?' }
  }
  // Don't split an item's own name at "and". A new line needs its own quantity.
  const parts = q.replace(/^(?:calculate |add up |total for |what is the total for )/, '')
    .split(/\s+(?:plus|\+)\s+|,\s+|\s+and\s+(?=\d|[a-z-]+ (?:metres?|meters?|m|kg|kilograms?|pieces?|litres?|liters?|hours?|days?|nights?|sessions?)\b)/)
  const lines = parts.map(part => quantityQuery(part) || pieces(part))
  const basket = parts.length > 1 && lines.every(line => line?.name)
  const comparison = /^(?:which (?:costs less|is cheaper)|price difference between)(?: per (metre|meter|kg|litre|piece|hour|day|night|session))?[, :]+(.+?) (?:or|and(?!.* (?:or|vs) )|vs) (.+)$/.exec(q)
  const choose = refs.length && ordinal.exec(q)
  const lowest = refs.length && cheaper.test(q)
  const delivery = refs.length && shipping.test(q) && refs.every(ref => ref.quantity)
  const repeat = refs.length && /^(?:how much is it|how much|its price|what is the price|tell me more|more details|what about it)$/.test(q)
  const change = increment ? [q,String((Math.round(Number(refs[focus].quantity)*1000)+Number(increment[1])*1000)/1000)] :
    refs.length && /^(?:what about |how about |and |for |how much for )?(\d{1,6}(?:\.\d{1,3})?)(?: instead)?$/.exec(q)
  if (change && Number(change[1])>1000000) return unknown
  // A bare correction such as "5 instead" must not select an item named "instead".
  const amount = !change && parts.length === 1 && lines[0]
  const relative = refs.length && amount?.name && /^(cheaper|cheapest|more expensive|first|second|third|last) (?:one|option)$/.exec(amount.name)
  const followUp = refs.length && (change || relative || (amount && !amount.name))
  if (!budget && !((deadline||detail) && detailName) && !comparison && !basket && !choose && !lowest && !repeat && !delivery && !followUp && !amount?.name) return null
  if (basket && lines.length > 5) return { answer: 'Please ask for an estimate for up to five items at a time.' }
  return resolve()

  async function resolve() {
    const inventory = new Map()
    function add(row) {
      const key = itemKey(row.name)
      const existing = inventory.get(key)
      if (!inventory.has(key)) inventory.set(key, row)
      else if (!existing || existing.text !== row.text) inventory.set(key, null)
    }
    for (const source of sources) {
      if (!source.published) continue
      for (const row of tableEvidence(source.publishedContent)) add(row)
      for (const text of sourceBlocks(source.publishedContent)) {
        const price = simplePrice(text)
        if (price && !/[|\t]/.test(text)) add({ text, name: price.name, amount: price.paise / 100 })
      }
    }
    for (const item of await getItems()) {
      add({ name: item.name, amount: item.pricePaise / 100, product: item.type === 'product',
        text: item.name + ' — ' + formatCataloguePrice(item.pricePaise) + '. ' + item.description })
    }
    if(budget) return budgetAnswer(inventory.get(itemKey(budget.name)),budget)
    if(deadline || detail) {
      const row=inventory.get(itemKey(detailName))
      if(!row) return null
      const context={references:[prior && itemKey(prior.name)===itemKey(row.name) && row.per===prior.per ? {...fresh(row),quantity:prior.quantity} : fresh(row)],focus:0}
      if(detail?.[1] && detail[1]!=='production time') {
        if (!row.min) return null
        return {answer:row.name+' — minimum order: '+row.min+' '+row.per+(row.per==='kg'||+row.min===1?'':'s')+'.',context}
      }
      if(!row.days) return null
      const days = deadline ? Number(deadline[2]||7) : null
      const warning=deadline && row.days>days?' That exceeds the requested time.':''
      return {answer:row.name+' — listed production time: '+row.days+' days.'+warning+' Delivery timing is unverified.',context}
    }
    if (comparison) {
      const pair = comparison.slice(2).map(name => inventory.get(itemKey(name)))
      const per = comparison[1] === 'meter' ? 'metre' : comparison[1]
      if (pair.some(row => !row)) return null
      if (per && pair.some(row => row.per !== per)) return unknown
      const verified = renderEvidence({ action: 'compare_prices', ids: [1, 2], missing: null }, pair)
      if (!verified) return unknown
      const [a, b] = pair
      return { ...verified, context: { references: pair.map(fresh),
        focus: a.amount === b.amount ? undefined : a.amount < b.amount ? 0 : 1 } }
    }
    const keys = basket ? lines : amount?.name && !relative ? [amount] : refs
    const rows = keys.map(key => inventory.get(itemKey(key.name)))
    if (rows.some(row => !row)) return amount?.name && !relative && !basket ? null : unknown
    if (!basket && (relative || !amount?.name) && rows.some((row, i) => (row.per || (row.product && 'piece') || undefined) !== refs[i].per &&
      !(row.product && !refs[i].per))) return unknown
    if (lowest || choose || repeat || relative) {
      const selection = (relative || choose)?.[1]
      if (lowest || ['cheaper', 'cheapest', 'more expensive'].includes(selection)) {
        if (rows.length < 2 || rows.some(row => row.per !== rows[0].per)) return unknown
        const prices = rows.map(row => row.amount)
        const target = (relative || choose)?.[1] === 'more expensive' ? Math.max(...prices) : Math.min(...prices)
        if (prices.indexOf(target) !== prices.lastIndexOf(target)) return { answer: 'More than one option has that price. Which item do you mean?' }
        focus = prices.indexOf(target)
      } else if (selection) focus = selection === 'last' ? rows.length - 1 : ['first', 'second', 'third'].indexOf(selection)
      if (!rows[focus]) return { answer: 'Which of the listed items do you mean?' }
      if (!relative) return { answer: rows[focus].text, context: { references: refs, focus,
        purpose:memory.purpose,ceiling:memory.ceiling,exclusive:memory.exclusive } }
    }
    let requested = keys
    if (followUp) {
      if (!rows[focus]) return { answer: 'Which of those items should I calculate the price for?' }
      const row = rows[focus]
      requested = [{ name: row.name, per: change ? row.per || (row.product && 'piece') : amount.per,
        quantity: change ? change[1] : amount.quantity }]
      rows.splice(0, rows.length, row)
    }
    const details = []
    const notes = new Set()
    const references = []
    let total = 0n
    for (const [i, row] of rows.entries()) {
      const { per, quantity } = requested[i]
      if (!quantity || +quantity <= 0 || !per || references.some(ref => ref.name === row.name)) return unknown
      if (row.quote && row.per === per) {
        const quote = row.quote(quantity)
        total += quote.total
        details.push(row.name + ' — ' + quote.text)
        if (quote.note) notes.add(quote.note)
      } else if (row.product && per === 'piece' && Number.isInteger(+quantity)) {
        const subtotal = Math.round(row.amount * 100) * Number(quantity)
        if (!Number.isSafeInteger(subtotal)) return unknown
        total += BigInt(subtotal)
        details.push(row.name + ' × ' + quantity + ' = ' + formatCataloguePrice(subtotal))
      } else return amount?.name && !basket ? null : unknown
      references.push({ ...fresh(row), per, quantity })
    }
    const context = { references, focus: rows.length === 1 ? 0 : undefined }
    if (delivery) return { ...deliveryRule(sources, faqs, total, !notes.size && !details.some(line => line.includes('below the minimum'))), context }
    if (rows.length > 1) {
      if (total > BigInt(Number.MAX_SAFE_INTEGER)) return unknown
      details.push('Combined base estimate: ' + formatCataloguePrice(Number(total)))
    }
    return { answer: [...details, ...notes].join('\n'), context }
  }
}
