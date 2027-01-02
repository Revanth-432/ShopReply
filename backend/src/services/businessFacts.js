import { tableAnswer, tablePriceSubject, tableQuery } from './priceTables.js'

// Compare complete item names. Never discard qualifiers or equate two facts
// just because they contain the same number.
export function itemKey(name) {
  return name.normalize('NFKC').toLowerCase().trim().replace(/^(?:a|an|the)\s+/, '').replace(/\s+/g, ' ')
}

export function priceSubject(question) {
  // Strip conversational framing only at the edges. Keep modifiers such as
  // "kids", "weekend", "without tax" and numbers as part of the subject.
  const text = itemKey(question).replace(/[?.!,।]+$/, '')
    .replace(/^(?:(?:please|pls|plz|hi|hello|hey|kindly)[, ]+|(?:(?:can|could|would) you (?:please )?)?(?:tell|show|give) me )+/u, '')
    .replace(/[, ]+(?:please|pls|plz|thanks|thank you)$/, '')
  // A question about a waiver needs a policy, not a price for the preceding words.
  if (/\bwithout (?:an? |the )?(?:fee|charge|cost)$/.test(text)) return null
  const unitPrice = /^(?:(?:what is|how much does) )?(.+?) (?:costs?|price|rate) (per [a-z]+)$/.exec(text)
  if (unitPrice) return itemKey(unitPrice[1]) + ' ' + unitPrice[2]
  const m = /^(?:how much (?:do you charge for|would (?:it|you) (?:cost|charge) for|is|for|does|would)|what do you charge for|(?:what(?:'s| is| are) )?(?:(?:your|the) )?(?:price|cost|rate|charges?|fee)(?: of| for)?) (.+?)(?: cost)?$/.exec(text)
    || /^(?:what (?:does|is) )?(.+?) (?:costs?|price|pricing|rate|charges?|fee)$/.exec(text)
  return m ? itemKey(m[1]) : null
}

export function simplePrice(text, question = '') {
  const match = /^(?:(.+?)\s*)?(?:₹|\binr\b|\brs\.?)\s*(\d{1,8}(?:,\d{2,3}){0,3}(?:\.\d{1,2})?)[.!]?$/iu.exec(text.trim())
  if (!match) return null
  const label = (match[1] || '').replace(/\s*[:—–-]$/, '').replace(/\s+(?:(?:price|cost)(?: is)?|is|costs?)$/i, '')
  const name = label ? itemKey(label) : priceSubject(question)
  if (!name || /[₹\n]|\b(?:from|starting|only|not|off|discount|under|over|per|plus|extra|between|instead)\b/i.test(name)) return null
  const paise = Math.round(Number(match[2].replaceAll(',', '')) * 100)
  return Number.isSafeInteger(paise) ? { name, paise } : null
}

export function answerKey(answer, question) {
  const price = simplePrice(answer, question)
  return price ? JSON.stringify([price.name, price.paise]) : answer.trim()
}

export function serviceListQuery(query) {
  return /^(?:(?:show|list)(?: me)? (?:your )?|(?:what|which) (?:are your )?)?services(?: list| do you (?:offer|provide|have))?[.!?]*$/i.test(query.trim())
}

// A precise price or list query is handled here even when the evidence is
// missing (null). Only other queries (undefined) continue to semantic search.
export function lookupFact(query, questions, notes, blocks) {
  const table = tableQuery(query)
  if (table) {
    const answer = tableAnswer(table, notes)
    if (answer !== undefined) return answer
  }
  const subject = priceSubject(query)
  const duration = /^(?:how long (?:does|will) (.+?) (?:take|last)|(?:what is (?:the )?)?duration (?:of|for) (.+?)|(.+?) duration)[?.!]*$/i.exec(query.trim())
  if (duration) {
    const wanted = itemKey(duration[1] || duration[2] || duration[3])
    const choices = new Map()
    const inspect = (text, title) => {
      const row = /^(.+?)\s+(?:(?:—|-)\s*(?:(?:₹|inr|rs\.?)\s*[\d,.]+\s*)?\(?|(?:takes|lasts|runs for)\s+)(\d+\s*(?:min(?:ute)?s?|hours?|hrs?))\)?[.!]?$/i.exec(text)
        || /^(?:we offer )?(.+?) for ₹[\d,.]+ lasting \d+ (?:minutes?|hours?)[.!]?$/i.exec(text)
      if (row && itemKey(row[1]) === wanted) choices.set(text, title ? title + ': ' + text : text)
    }
    for (const faq of questions) inspect(faq.answer)
    for (const source of notes) for (const text of blocks(source.content)) inspect(text, source.title)
    if (choices.size) return choices.size === 1 ? choices.values().next().value : null
  }
  const list = serviceListQuery(query)
  if (!subject && !list) return undefined
  const found = new Map()
  function add(text, question = '', title) {
    if (list) {
      if (!serviceListQuery(question) && !/^(?:(?:our )?services(?:(?: offered)?\s*[:–-]\s*\S| include \S)|we (?:offer|provide) .+(?:, | and )\S)/i.test(text)) return
    } else {
      const price = simplePrice(text, question)
      if (price) {
        const askedFor = priceSubject(question)
        if (price.name !== subject || (askedFor && askedFor !== subject)) return
      } else {
        // A more detailed statement can stand alone, but cannot be
        // collapsed with another price or stripped of its conditions.
        const label = /^(?:we offer )?(.+?) (?:for|costs?|is|starts? at|from|—)\s*(?:₹|inr\b|rs\.?)\s*\d/i.exec(text)
        if (!label || itemKey(label[1]) !== subject) return
      }
    }
    const key = answerKey(text, question)
    if (!found.has(key)) found.set(key, title ? title + ': ' + text : text)
  }
  // Preserve owner FAQ precedence only when the question also identifies
  // the service. An unrelated fragment mentioning the price is not authoritative.
  if (subject) {
    for (const faq of questions) {
      if (!faq.fromReply && priceSubject(faq.question) === subject) add(faq.answer, faq.question)
    }
    if (found.size) return found.size === 1 ? found.values().next().value : null
  }
  for (const faq of questions) add(faq.answer, faq.question)
  for (const source of notes) {
    const passages = blocks(source.content)
    for (const text of passages) add(text, '', source.title)
    if (list) {
      // Only a labelled, contiguous bullet list belongs to this heading.
      const menu = /^(?:our )?services:\s*\r?\n(?:[ \t]*[-•*][ \t]+[^\r\n]+(?:\r?\n|$))+/im.exec(source.content)
      if (menu && menu[0].length <= 420) add(menu[0].trim(), 'services', source.title)
      // A price sheet can be the only menu. List names from priced rows,
      // never guess the type of an unlabelled product sheet.
      if (!menu && /^(?:(?:our )?(?:service(?:s| menu| prices| list)|treatments)|[^\n]{0,80}\bmenu|service\s*(?:\||\s)\s*price(?: \(inr\))?)\s*[:|–-]?\s*$/im.test(source.content)) {
        const names = passages.filter(row => simplePrice(row) || / — ₹[\d,.]+ \(\d+ (?:minutes?|mins?|hours?)\)$/i.test(row)).map(row =>
          row.split(/₹|\binr\b|\brs\.?/i)[0].replace(/[\s:–—-]+$/, '').trim())
        if (names.length && names.length <= 20) add('Services: ' + names.join(', '), 'services', source.title)
      }
    }
  }
  if (subject) {
    const answer = tableAnswer(tablePriceSubject(subject), notes)
    if (answer !== undefined) return found.size ? null : answer
  }
  return found.size === 1 ? found.values().next().value : null
}
