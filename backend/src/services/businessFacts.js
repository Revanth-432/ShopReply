// Compare complete item names. Never discard qualifiers or equate two facts
// just because they contain the same number.
export function itemKey(name) {
  return name.normalize('NFKC').toLowerCase().trim().replace(/^(?:a|an|the)\s+/, '').replace(/\s+/g, ' ')
}

export function priceSubject(question) {
  const text = itemKey(question).replace(/[?.!]+$/, '')
  const m = /^(?:how much (?:is|for|does)|(?:what(?:'s| is) )?(?:the )?(?:price|cost|rate)(?: of| for)?) (.+?)(?: cost)?$/.exec(text)
    || /^(?:what (?:does|is) )?(.+?) (?:costs?|price|pricing|rate|charges?)$/.exec(text)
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
  const subject = priceSubject(query)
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
        const label = /^(?:we offer )?(.+?) (?:for|costs?|is|starts? at|from)\s*₹\s*\d/i.exec(text)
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
    for (const text of blocks(source.content)) add(text, '', source.title)
    if (list) {
      // Only a labelled, contiguous bullet list belongs to this heading.
      const menu = /^(?:our )?services:\s*\r?\n(?:[ \t]*[-•*][ \t]+[^\r\n]+(?:\r?\n|$))+/im.exec(source.content)
      if (menu && menu[0].length <= 420) add(menu[0].trim(), 'services', source.title)
    }
  }
  return found.size === 1 ? found.values().next().value : null
}
