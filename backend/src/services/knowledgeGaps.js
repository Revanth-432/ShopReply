import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import KnowledgeGap from '../models/KnowledgeGap.js'

const offerDurationMs = 15 * 60 * 1000

function offerSignature(value, shopId, sessionId, secret) {
  return createHmac('sha256', secret).update(`knowledge-gap\0${shopId}\0${sessionId}\0${value}`).digest('hex')
}

export function createKnowledgeGapOffer(shopId, sessionId, secret) {
  const value = `${Date.now() + offerDurationMs}.${randomBytes(12).toString('hex')}`
  return `${value}.${offerSignature(value, shopId, sessionId, secret)}`
}

export function validKnowledgeGapOffer(offer, shopId, sessionId, secret) {
  if (!/^\d{13}\.[a-f0-9]{24}\.[a-f0-9]{64}$/.test(offer)) return false
  const [expiresAt, nonce, signature] = offer.split('.')
  if (Number(expiresAt) <= Date.now()) return false
  const expected = offerSignature(`${expiresAt}.${nonce}`, shopId, sessionId, secret)
  return timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expected, 'hex'))
}

export const KnowledgeGapInput = z.object({
  question: z.string().trim().min(1).max(500),
  reviewed: z.literal(true),
  offer: z.string().max(104),
}).strict()

export function reviewGapQuestion(question) {
  const singleLine = question.normalize('NFKC').replace(/\s+/gu, ' ').trim()
  const normalized = singleLine.toLowerCase().replace(/[?!.।]+$/u, '').trim()
  if (!/[\p{L}\p{N}]/u.test(normalized) || singleLine.length > 500) return { error: 'Enter a question up to 500 characters.' }

  // Block recognizable details while relying on the owner's review for private details without a standard format.
  const email = /[^\s@]+@[^\s@]+\.[^\s@]+/u
  const phone = /(?:\p{Nd}[\s()+./-]*){7,}/u
  const personalLabel = /\b(?:my name is|customer name|phone number\s*:|order (?:number|no\.?|id|ref(?:erence)?)(?=\s|:|#)|order\s*#\s*[\p{L}\p{N}-]|order\s+[\p{L}-]*\p{Nd})/iu
  if (email.test(singleLine) || phone.test(singleLine) || personalLabel.test(singleLine)) {
    return { error: 'Remove names, phone numbers, email addresses, and order details before saving.' }
  }
  return { question: singleLine, questionKey: createHash('sha256').update(normalized).digest('hex') }
}

export async function recordKnowledgeGap(shopId, { question, questionKey }) {
  await KnowledgeGap.init()
  const filter = { shopId, questionKey }
  const observation = { $inc: { count: 1 }, $max: { lastSeenAt: new Date() } }
  try {
    return await KnowledgeGap.findOneAndUpdate(filter, {
      ...observation, $setOnInsert: { question, status: 'Open' },
    }, { upsert: true, returnDocument: 'after' })
  } catch (error) {
    if (error?.code !== 11000) throw error
    return KnowledgeGap.findOneAndUpdate(filter, observation, { returnDocument: 'after' })
  }
}
