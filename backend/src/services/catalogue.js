import { z } from 'zod'
import CatalogueItem from '../models/CatalogueItem.js'

const itemType = z.enum(['product', 'service'])
const inr = z.string().trim().regex(/^\d{1,8}(?:\.\d{1,2})?$/)

function toPaise(amount) {
  const [rupees, fraction = ''] = amount.split('.')
  return Number(rupees) * 100 + Number(fraction.padEnd(2, '0'))
}

export const CatalogueItemInput = z.object({
  name: z.string().trim().min(1).max(120),
  type: itemType,
  description: z.string().trim().min(1).max(300),
  price: inr.refine((amount) => toPaise(amount) <= 1_000_000_000),
}).strict().transform(({ price, ...item }) => ({ ...item, pricePaise: toPaise(price) }))

export const CatalogueBudget = z.object({
  amount: z.number().min(0).max(99_999_999.99),
  comparison: z.enum(['under', 'up_to']),
}).strict()

export const SearchCatalogueArgs = z.object({
  query: z.string().trim().max(120).nullable(),
  type: itemType.nullable(),
  budget: CatalogueBudget.nullable(),
}).strict()

// Verify common explicit numeric limits even when the classifier omits or misreads one.
const budgetAmount = String.raw`(?:₹\s*|(?:INR|Rs\.?|rupees)\s*)?(\d[\d,]*(?:\.\d{1,2})?)(?!\d|[.,]\d)`
const englishLimit = new RegExp(String.raw`(?:\b(under|below|less than or equal to|less than|up to|at most|within|maximum|max(?:imum)? budget of|budget of|budget is)\s+|(<=|<)\s*)${budgetAmount}`, 'giu')
const localLimit = new RegExp(String.raw`${budgetAmount}\s*(?:(?:rupees|rs|rupaye|रुपये|రూపాయల)\s+)?(lopu\b|కంటే\s+తక్కువ|లోపు|వరకు|varaku\b|se\s+kam\b|ke\s+andar\b|tak\b|से\s+कम|के\s+अंदर|तक)`, 'giu')
const currencyBudget = new RegExp(String.raw`(?:₹\s*|(?:INR|Rs\.?)\s*)(\d[\d,]*(?:\.\d{1,2})?)\s+budget\b`, 'giu')
const strictLimits = new Set(['under', 'below', 'less than', '<', 'lopu', 'కంటే తక్కువ', 'లోపు', 'se kam', 'ke andar', 'से कम', 'के अंदर'])

export function resolveCatalogueBudget(question, classifiedBudget) {
  const detected = []
  for (const [, words, symbol, amount] of question.matchAll(englishLimit)) {
    detected.push({ amount: Number(amount.replaceAll(',', '')), comparison: strictLimits.has((words ?? symbol).toLowerCase()) ? 'under' : 'up_to' })
  }
  for (const [, amount, comparison] of question.matchAll(localLimit)) {
    detected.push({ amount: Number(amount.replaceAll(',', '')), comparison: strictLimits.has(comparison.replace(/\s+/g, ' ').toLowerCase()) ? 'under' : 'up_to' })
  }
  for (const [, amount] of question.matchAll(currencyBudget)) {
    detected.push({ amount: Number(amount.replaceAll(',', '')), comparison: 'up_to' })
  }
  const verified = detected.filter((candidate) => CatalogueBudget.safeParse(candidate).success)
  if (!verified.length) return classifiedBudget
  return verified.reduce((tightest, candidate) => {
    if (candidate.amount < tightest.amount || (candidate.amount === tightest.amount && candidate.comparison === 'under')) return candidate
    return tightest
  })
}

const genericTerms = new Set(['a', 'an', 'the', 'and', 'or', 'with', 'for', 'of', 'any', 'what', 'available', 'best', 'recommend', 'recommendations', 'options', 'cheap', 'affordable', 'budget', 'item', 'items', 'product', 'products', 'service', 'services', 'rupees', 'inr', 'under', 'below', 'within'])

export function formatCataloguePrice(pricePaise) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: pricePaise % 100 ? 2 : 0 }).format(pricePaise / 100)
}

export async function searchPublishedCatalogue(shopId, { query, type, budget }, customerOnly = false) {
  const filter = { shopId, published: true }
  if (customerOnly) filter.customerVisible = true
  if (type) filter.type = type
  if (budget) {
    const paise = Math.round(budget.amount * 100)
    filter.pricePaise = budget.comparison === 'under' ? { $lt: paise } : { $lte: paise }
  }
  const words = (query?.toLowerCase().match(/\p{L}[\p{L}\p{M}]*/gu) || []).filter((word) => !genericTerms.has(word))
  const terms = [...new Set(words)].slice(0, 6)
  if (terms.length) {
    filter.$and = terms.map((term) => {
      const match = new RegExp(term, 'i')
      return { $or: [{ name: match }, { description: match }] }
    })
  }
  return CatalogueItem.find(filter).select('name pricePaise -_id').sort({ pricePaise: 1, name: 1, _id: 1 }).limit(3).lean()
}
