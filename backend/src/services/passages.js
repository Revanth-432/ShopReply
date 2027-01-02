// Work from reviewed text, including old drafts extracted before column
// boundaries were available. Never align two independent lists by position.
const amount = /^(?:₹|inr\b|rs\.?)\s*[\d,]+(?:\.\d{1,2})?$/i
const duration = /^\d+\s*(?:mins?|minutes?|hrs?|hours?)$/i
const label = /^[\p{L}\p{M}][\p{L}\p{M}\d &'/()-]{0,90}$/u

export function passageRows(content) {
  const lines = String(content || '').split(/\r?\n/).map(line => line.trim())
  const rows = []
  let inr = false
  let unitRate = false
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]
    if (!line) { inr = unitRate = false; continue }
    const cells = line.replace(/^\||\|$/g, '').split(/\s*(?:\||\t+)\s*/).map(x => x.trim())
    if (cells.length < 2) unitRate = false
    // Leave unit-priced rows to the column-aware parser. Flattening these
    // into a second, unitless price would contradict the same saved rate.
    if (cells.length > 1 && /(?:\binr\b|₹)\s*(?:\/|per )\s*[a-z]+\b/i.test(cells.at(-1))) {
      unitRate = true
      inr = false
    } else if (/^(?:item|service|product|name|description)\b.*\b(?:price|cost|fee|rate)\b/i.test(line)) {
      unitRate = false
      inr = /₹|\binr\b/i.test(line)
    } else if (cells.length >= 2 && cells[0] && cells[0].length <= 100) {
      let last = cells.at(-1)
      if (inr && /^[\d,]+(?:\.\d{1,2})?$/.test(last)) last = '₹' + last
      const middle = cells.slice(1, -1)
      if (!unitRate && amount.test(last) && (!middle.length || (middle.length === 1 && duration.test(middle[0])))) {
        line = cells[0] + ' — ' + last + (middle.length ? ' (' + middle[0] + ')' : '')
      }
    } else if (label.test(line) && amount.test(lines[i+1] || '') &&
        !amount.test(lines[i+2] || '') && !/^(?:price|cost|fee|rate|total|subtotal|services?)$/i.test(line)) {
      line += ' — ' + lines[++i]
    } else if (/^(?:q|question)\s*:/i.test(line) && /^(?:a|answer)\s*:/i.test(lines[i+1])) {
      line += ' ' + lines[++i]
    }
    rows.push(line)
  }
  return rows
}

// Preserve complete menu rows, currency abbreviations and short Q/A pairs.
// Split prose at sentence boundaries, then wrap long sentences at a word.
export function sourceBlocks(content, limit = 420) {
  const result = []
  for (const row of passageRows(content)) {
    const sentences = /^(?:q|question)\s*:/i.test(row) ? [row] :
      row.split(/(?<!\bRs\.)(?<!\ba\.m\.)(?<!\bp\.m\.)(?<=[.!?।])\s+/iu)
    for (let remaining of sentences) {
      while (remaining.length > limit) {
        let at = remaining.lastIndexOf(' ', limit)
        if (at < limit / 2) at = limit
        if (/[\uD800-\uDBFF]/.test(remaining[at-1])) at--
        result.push(remaining.slice(0, at).trim())
        remaining = remaining.slice(at).trim()
      }
      if (remaining) result.push(remaining)
    }
  }
  return result
}

// Exact word overlap, weighted towards discriminating terms. Scores are
// used for retrieval only. They are never proof of a price or policy.
export function lexicalRank(question, entries) {
  const tokens = text => new Set(text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu))
  const query = tokens(question)
  const freq = new Map()
  const rows = entries.map(entry => {
    const hits = [...tokens(entry.text)].filter(word => query.has(word))
    for (const word of hits) freq.set(word, (freq.get(word) || 0) + 1)
    return { entry, hits }
  })
  return rows.map(({ entry, hits }) => ({
    entry, overlap: hits.reduce((sum, word) => sum + Math.log(1 + entries.length / freq.get(word)), 0),
  })).sort((a,b) => b.overlap - a.overlap)
}
