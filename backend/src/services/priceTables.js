// Read headers from the same saved snapshot as the row. Never infer a price
// from column order, the largest number, or a separate list of amounts.
const priceHeader = /^(?:(?:unit |base )?(?:price|cost|rate|fee)\s*)?\(?(?:inr|₹)(?:\s*(?:\/|per )\s*([a-z]+))?\)?$/i
const money = /^(?:₹|INR\s*)?\s*(\d{1,8}(?:,\d{2,3})*(?:\.\d{1,2})?)$/i
const units = new Map([['m','metre'],['meter','metre'],['meters','metre'],['metres','metre'],['mtr','metre'],['mtrs','metre'],
  ['kgs','kg'],['kilogram','kg'],['kilograms','kg'],['pc','piece'],['pcs','piece'],['pieces','piece'],
  ['l','litre'],['liter','litre'],['liters','litre'],['litres','litre'],
  ['hours','hour'],['hr','hour'],['hrs','hour'],['days','day'],['nights','night'],['sessions','session']])
const unit = value => units.get(value) || value
export const canonicalUnit = unit
const normalize = value => value.normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ')
const split = line => line.replace(/^\||\|$/g,'').split(/\||\t/).map(value => value.trim())

function* rows(content, priceOnly) {
  let header
  const lines = content.split(/\r?\n/).map(line => line.trim())
  for (const [i,line] of lines.entries()) {
    if (!/[|\t]/.test(line)) { header = null; continue }
    const cells = split(line)
    const columns = cells.flatMap((cell,index) => priceHeader.test(cell) ? [index] : [])
    if (columns.length) {
      header = null
      const index = columns[0]
      if (columns.length !== 1 || index === 0 || cells.length > 20 || !cells[0] || cells.some(c => c.length > 60)) continue
      const per = unit(priceHeader.exec(normalize(cells[index]))[1])
      const previous = lines[i-1]?.split(/(?<=[.!?])\s+/).at(-1)
      const note = previous?.length <= 180 && /\b(?:prices?|rates?)\b/i.test(previous) &&
        !/^(?:(?:published|current|unit) )?(?:prices?|rates?)\s*:?$/i.test(previous) && !/[|\t]/.test(previous) ? previous : ''
      // A minimum qualifier belongs to this table only when it appears
      // in the short explanatory text immediately following the rows.
      let end = i + 1
      while (lines[end]) {
        const next = split(lines[end])
        if (next.length !== cells.length || next.some(cell => priceHeader.test(cell))) break
        end++
      }
      const explanation = lines.slice(end, end + 2).join(' ').split(/[|\t]/, 1)[0]
      const scope = explanation.match(/\bminimum applies to each (shade|colou?r|size|item|design|variant)\b/i)?.[1]
      header = { cells, index, per, note, scope }
      continue
    }
    if (!header || cells.length !== header.cells.length) { header = null; continue }
    const { index, per, note } = header
    // The original passage parser already keeps simple service prices and
    // durations together. Do not replace those more complete answers.
    if (priceOnly && !per && index === cells.length-1 &&
        /^(?:item|service|product|name|description)\b/i.test(header.cells[0]) &&
        /\b(?:price|cost|fee|rate)\b/i.test(header.cells[index]) &&
        (index === 1 || (index === 2 && /^\d+\s*(?:mins?|minutes?|hrs?|hours?)$/i.test(cells[1])))) continue
    const amount = money.exec(cells[index])
    const name = cells[0]
    if (!amount || !name || name.length > 100 || !/\p{L}/u.test(name)) continue
    const price = '₹' + amount[1] + (per ? ' per ' + per : '')
    yield { name, price, per, note, cells, headers:header.cells, amount:amount[1], scope:header.scope }
  }
}

const smallNumbers = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const tens = 'zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')

function quantityText(text) {
  if (/^(?:\d{1,7}|\d{1,3}(?:,\d{3}){1,2})(?:\.\d{1,3})?$/.test(text)) {
    const value = Number(text.replaceAll(',', ''))
    return value > 0 && value <= 1000000 ? String(value) : null
  }
  const [first, second, extra] = text.split(/[ -]/)
  if (extra !== undefined) return null
  const ones = smallNumbers.indexOf(second || first)
  const decade = tens.indexOf(first)
  if (decade >= 2 && (!second || (ones > 0 && ones < 10))) return String(10 * decade + (second ? ones : 0))
  return !second && ones > 0 ? String(ones) : null
}

const amountAndUnit = new RegExp(
  '(?:^| )(\\d[\\d,]*(?:\\.\\d+)?|(?:' + tens.slice(2).join('|') + ')(?:[ -](?:' +
  smallNumbers.slice(1,10).join('|') + '))?|' + smallNumbers.slice(1).join('|') +
  ') ?(m|mtrs?|metres?|meters?|kgs?|kilograms?|pcs?|pieces?|l|litres?|liters?|hours?|hrs?|days?|nights?|sessions?)(?= |$)'
)

// Keep everything outside the quantity and conversational framing as the
// item key. In particular, never drop modifiers such as "organic".
export function quantityQuery(question) {
  const text = normalize(question).replace(/[?.!]+$/, '')
    .replace(/^(?:(?:actually|sorry|no),? )?(?:i meant|make (?:it|that)|change (?:it|that) to) /, '')
    .replace(/^(?:(?:can|could|would) you )?(?:please )?(?:give me |send me )?(?:a )?quote (?:me )?(?:for )?/, '')
    .replace(/^(?:please |can you tell me |tell me |what about |how about |and )/, '')
    .replace(/ (?:please|pls)$/, '')
    .replace(/^(?:how much(?: (?:will|would|does|do|is|are|for))?|what (?:will|would|does|is)|what's) /, '')
    .replace(/^(?:the )?(?:total )?(?:price|cost|rate|estimate) (?:of |for )?/, '')
    .replace(/^(?:if i buy|i need|i want|for|it cost for|i pay for|you charge for) /, '')
    .replace(/,? how much (?:would|will|does) (?:it|that) cost$/, '')
    .replace(/ (?:price|costs?|rate|in total|how much)$/, '')
  const part = amountAndUnit.exec(text)
  if (!part) return null
  const quantity = quantityText(part[1])
  if (!quantity) return null
  const before = text.slice(0,part.index).replace(/(?:^| )(?:(?:price|cost|rate) )?for$/, '')
  const after = text.slice(part.index + part[0].length).trim().replace(/^of /, '')
  if (before && after) return null
  const name = (before || after).replace(/^(?:the |it$|this$|that$)/, '')
  return { name, quantity, per:unit(part[2]) }
}

const measure = (value, per) => value + ' ' + per + (per !== 'kg' && Number(value) !== 1 ? 's' : '')

// Use integer paise and thousandths of a unit. Round once, at the end.
function estimate(row, quantity, withTotal = false) {
  const [whole, fraction = ''] = row.amount.replaceAll(',', '').split('.')
  const paise = BigInt(whole + fraction.padEnd(2, '0'))
  const scaled = BigInt(Math.round(Number(quantity) * 1000))
  const total = (paise * scaled + 500n) / 1000n
  const price = (total / 100n).toLocaleString('en-IN') + (total % 100n ? '.' + String(total % 100n).padStart(2,'0') : '')
  const lines = [measure(quantity,row.per) + ' × ' + row.price + ' = ₹' + price + ' (base estimate).']
  const min = row.headers.findIndex(h => /^(?:min\.?|minimum(?: order(?: quantity)?)?|moq)(?: \(\w+\))?$/i.test(h))
  if (min > 0) {
    const minUnit = unit(normalize(row.headers[min]).match(/\((\w+)\)$/)?.[1])
    const minimum = quantityText(normalize(row.cells[min]))
    if (minimum && minUnit === row.per) {
      const scope = row.scope ? ' per ' + row.scope : ''
      lines.push((Number(quantity) < Number(minimum) ? 'This is below the minimum order of ' : 'Minimum order: ') +
        measure(minimum, minUnit) + scope + '.')
    } else if (row.cells[min]) lines.push(row.headers[min] + ': ' + row.cells[min].slice(0,80))
  }
  const text = lines.join('\n')
  return withTotal ? { text, total, note: row.note } : text
}

export function tableQuery(question) {
  const q = normalize(question).replace(/[?.!]+$/, '')
  if (/^(?:(?:show|give|send|share|list)(?: me)? )?(?:(?:the|your|full) )?(?:catalogue|catalog|price list|pricelist)$/.test(q)) return { list:true }
  const field = /^(?:what is (?:the )?)?(gsm|minimum order(?: quantity)?|moq|common uses|production time) (?:for|of) (.+)$/.exec(q)
  if (field) return { field:field[1], name:field[2] }
  const suffix = /^(.+?) (gsm|minimum order(?: quantity)?|moq|common uses|production time)$/.exec(q)
  if (suffix) return { field:suffix[2], name:suffix[1] }
  return quantityQuery(q)
}

function valueFor(row, field) {
  const column = field === 'gsm' ? /^gsm$/i : field === 'common uses' ? /^(?:(?:common |typical )?uses?|suitable for|best for|applications?)$/i
    : field === 'production time' ? /^(?:production )?days$/i : /^(?:min\.?|minimum(?: order(?: quantity)?)?|moq)(?: \(\w+\))?$/i
  const i = row.headers.findIndex(h => column.test(h))
  return i > 0 && row.cells[i] && row.cells[i].length <= 120 ? row.headers[i] + ': ' + row.cells[i] : null
}

// Reuse the validated column mapping. A bare numeric cell is never a price.
export function* tableEvidence(content) {
  for (const row of rows(content, false)) {
    const details = ['common uses', 'gsm', 'minimum order', 'production time']
      .map(field => valueFor(row, field)).filter(Boolean)
    if (row.scope) details.push('Minimum applies to each ' + row.scope)
    const note = row.note.replace(/^(Prices|Rates) below /i, '$1 ')
    const text = [row.name + ' — ' + row.price, ...details, note].filter(Boolean).join('. ')
    const uses = valueFor(row, 'common uses')?.split(': ').slice(1).join(': ')
    const min = valueFor(row,'minimum order')?.match(/\((\w+)\): ([\d,.]+)$/)
    const days = valueFor(row,'production time')?.match(/: (\d{1,4})$/)
    yield { text, uses, name: row.name, per: row.per, amount: Number(row.amount.replaceAll(',', '')),
      rawMinimum:valueFor(row,'minimum order'), scope:row.scope,
      min: min && unit(min[1].toLowerCase())===row.per ? quantityText(min[2]) : null,
      days:days && Number(days[1]),
      quote: quantity => estimate(row, quantity, true) }
  }
}

export function tableAnswer(request, sources) {
  const results = new Map()
  const notes = new Set()
  for (const source of sources) {
    for (const row of rows(source.content, !request.list && !request.field)) {
      const key = normalize(row.name)
      if (!request.list && (key !== request.name || (request.per && request.per !== row.per))) continue
      const value = request.quantity ? estimate(row, request.quantity)
        : request.field ? valueFor(row, request.field) : row.price
      if (!value) continue
      if (results.has(key) && results.get(key).value !== value) return null
      results.set(key, { name:row.name, value, title:source.title })
      if (!request.field) notes.add(row.note)
    }
  }
  if (!results.size) return request.quantity ? null : undefined
  const items = [...results.values()]
  const first = items[0]
  const label = request.list ? 'Catalogue' : first.title
  const limit = 24
  const lines = items.slice(0,limit).map(({name,value}) => (request.list ? '• ' : '') + name + ' — ' + value)
  if (items.length > limit) lines.push('Ask about a specific item for more prices.')
  if (notes.size === 1 && !notes.has('')) lines.push([...notes][0].replace(/^(Prices|Rates) below /i, '$1 '))
  return (label ? label + (request.list ? '\n' : ': ') : '') + lines.join('\n')
}

export function tablePriceSubject(subject) {
  const match = /^(.+?) (?:per |\/)([a-z]+)$/.exec(subject)
  return match ? { name:match[1], per:unit(match[2]) } : { name:subject }
}

