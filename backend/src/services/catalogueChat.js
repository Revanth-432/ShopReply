import { itemKey, priceSubject } from './businessFacts.js'
import CatalogueItem from '../models/CatalogueItem.js'
import { formatCataloguePrice, resolveCatalogueBudget } from './catalogue.js'

// Remove conversational framing while keeping item qualifiers such as "kids" or "deluxe".
const framing = new Set((
  'a an the this that my me us i we you u your ur yours our shop store please pls plz hi hello hey ' +
  'what whats which r are is s do does can could would will how much may d like want to know more about abt ' +
  'tell show give send share see view browse get buy looking find for there here all of any in at on and or ' +
  'have got offer offers offered offering offerings provide provided sell carry available options include includes ' +
  'cost costs price prices pricing rate rates charge charges details info information recommend describe description ' +
  'full complete entire with along kind kinds type types different guys currently'
).split(' '))
const categories = new Set(['catalogue', 'catalog', 'menu', 'list', 'pricelist', 'items', 'item', 'product', 'products', 'service', 'services'])
const browse = /\b(?:catalogue|catalog|menu|list|pricelist|items|products?|services?|prices|pricing|rates|offerings)\b|\bwhat(?: all)? (?:do |can )?(?:you|u) (?:offer|sell|provide|have|carry)\b/
const budgetWords = new Set('under below less than or equal to up at most within maximum max budget of is rs inr rupees'.split(' '))

function words(value) {
  return value.normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || []
}

// Compare complete words, allowing spacing variants like "hair cut" and "haircut".
function matchesName(name, terms) {
  const tokens = words(name).filter(word => !framing.has(word) && !categories.has(word))
  const compact = terms.join('')
  for (let start = 0; start < tokens.length; start++) {
    let phrase = ''
    for (let end = start; end < tokens.length; end++) {
      phrase += tokens[end]
      if (phrase === compact || phrase + 's' === compact || phrase === compact + 's') return true
      if (phrase.length > compact.length) break
    }
  }
  return terms.every(term => tokens.includes(term))
}

export function customerItems(shopId, type, ids, privateAgent = false) {
  const filter = { shopId, published: true }
  if (!privateAgent) filter.customerVisible = true
  if (type) filter.type = type
  if (ids) filter._id = { $in: ids }
  return CatalogueItem.find(filter).select('name type pricePaise description')
    .sort({ pricePaise: 1, name: 1, _id: 1 }).lean()
}

export async function catalogueChat(shopId, question, privateAgent = false) {
  const tokens = words(question)
  const text = tokens.join(' ')
  const budget = resolveCatalogueBudget(question, null)
  const terms = tokens.filter(word => !framing.has(word) && !categories.has(word) &&
    !(budget && (budgetWords.has(word) || /^\d+$/.test(word))))
  if (!terms.length && !browse.test(text) && !budget) return null
  const services = /\bservices?\b/.test(text)
  const products = /\bproducts?\b/.test(text)
  const type = services === products ? null : services ? 'service' : 'product'
  const items = await customerItems(shopId, type, undefined, privateAgent)
  const subject = terms.length && (budget ? terms.join(' ') : priceSubject(question))
  const matches = !terms.length ? items : items.filter(item =>
    subject && item.type === 'service'
      ? itemKey(item.name).replaceAll(' ', '') === subject.replaceAll(' ', '')
      : matchesName(item.name, terms))
  if (!matches.length) return null

  const cap = budget && Math.round(budget.amount * 100)
  const results = budget ? matches.filter(item =>
    budget.comparison === 'under' ? item.pricePaise < cap : item.pricePaise <= cap) : matches
  if (!results.length) return { answer: 'I couldn’t find a matching catalogue item in that budget.' }

  const title = terms.length ? 'Here’s what I found' : type ? 'Our ' + type + 's' : 'Our catalogue'
  return { results, title }
}

// Only these four fields may leave the server.
export function catalogueReply(results, title) {
  const itemsForChat = results.map(({ name, description, type, pricePaise }) =>
    ({ name, description, type, price: formatCataloguePrice(pricePaise) }))
  const answer = [title, ...itemsForChat.map(item => '• ' + item.name + ' — ' + item.price + '\n' + item.description)].join('\n')
  return { answer, catalogue: { title, items: itemsForChat } }
}
