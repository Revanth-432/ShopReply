import { createHash, createHmac, randomBytes } from 'node:crypto'
import Shop from '../models/Shop.js'
import { z } from 'zod'

const retryWindow = 23 * 60 * 60 * 1000
const lease = 60_000
export const digest = token => createHash('sha256').update(token).digest('hex')

function continuation(widget, id) {
  return createHmac('sha256', process.env.SHOPREPLY_EMAIL_SECRET).update(`continue:${widget}:${id}`).digest('hex')
}

function frontendUrl(value) {
  const url = new URL(value)
  const local = ['localhost', '127.0.0.1'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) throw Error()
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw Error()
  return { base: url.origin, local }
}

export function emailConfiguration(env = process.env, transport) {
  const missing = []
  let local = false
  try { local = frontendUrl(env.SHOPREPLY_PUBLIC_URL).local }
  catch { missing.push('SHOPREPLY_PUBLIC_URL') }
  if (!(env.SHOPREPLY_EMAIL_SECRET?.trim().length >= 32)) missing.push('SHOPREPLY_EMAIL_SECRET')
  const sender = env.SHOPREPLY_EMAIL_FROM?.trim()
  const address = /^[^<>\r\n]+<([^<>]+)>$/.exec(sender)?.[1] ?? sender
  const testSender = /@resend\.dev$/i.test(address || '')
  if (!transport && (!z.email().safeParse(address).success || (testSender && (!local || address.toLowerCase() !== 'onboarding@resend.dev')))) {
    missing.push('SHOPREPLY_EMAIL_FROM')
  }
  if (!transport && !/^re_[A-Za-z0-9_-]{10,}$/.test(env.RESEND_API_KEY || '')) missing.push('RESEND_API_KEY')
  return { ready: !missing.length, missing, local, testSender }
}

export function origin() {
  if (!(process.env.SHOPREPLY_EMAIL_SECRET?.trim().length >= 32)) throw Error()
  return frontendUrl(process.env.SHOPREPLY_PUBLIC_URL).base
}

export async function resend({ to, subject, text, html, key }) {
  const { RESEND_API_KEY, SHOPREPLY_EMAIL_FROM: from } = process.env
  if (!emailConfiguration().ready) throw Error()
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify({ from, to: [to], subject, text, html }),
  })
  if (!response.ok) {
    // Keep recipient, message, links, credentials and provider response bodies private.
    const hint = {
      401: 'Check RESEND_API_KEY.',
      403: 'Check sender domain, API key permissions and test recipient restrictions.',
      422: 'Check sender and recipient settings.',
      429: 'Sending limit reached. Try again later.',
    }[response.status] || 'Check the provider dashboard.'
    console.warn('ShopReply email rejected (HTTP ' + response.status + '). ' + hint)
    throw Error()
  }
  if (!(await response.json()).id) throw Error()
}

export function verification(to) {
  const token = randomBytes(32).toString('hex')
  return {
    token, fields: { replyEmail: to, emailConsentAt: new Date(), verificationHash: digest(token), verificationExpiresAt: new Date(Date.now() + 900000) },
  }
}

export async function invite(widget, id, invite, transport = resend, key = 'verify-' + id) {
  try {
    const url = `${origin()}/verify-email#${widget}.${id}.${invite.token}`
    await transport({ to: invite.fields.replyEmail, key, subject: 'Confirm email for ShopReply',
      text: `Confirm this address to receive future shop replies within one conversation. This link expires in 15 minutes. If you did not request this, ignore this email.\n\n${url}` })
    return 'pending'
  } catch {
    console.warn('ShopReply verification email failed. Check mail settings and network access.')
    return 'failed'
  }
}

export async function verify(widget, id, token) {
  origin()
  const result = await Shop.updateOne({
    publicWidgetId: widget, widgetEnabled: true,
    conversations: { $elemMatch: { _id: id, verificationHash: digest(token), verificationExpiresAt: { $gt: new Date() }, emailConsentAt: { $exists: true } } },
  }, {
    $set: { 'conversations.$.verifiedAt': new Date(), 'conversations.$.continuationHash': digest(continuation(widget, id)) },
    $unset: { 'conversations.$.verificationHash': 1, 'conversations.$.verificationExpiresAt': 1 },
  })
  return result.modifiedCount === 1
}

export function deliveryView(message) {
  const status = message.emailStatus || 'disabled'
  const stale = status === 'pending' && Date.now() - (message.emailAttemptAt || message.createdAt) >= lease
  return {
    emailStatus: stale ? 'failed' : status,
    canRetryEmail: (stale || status === 'failed') && Date.now() - message.createdAt < retryWindow,
  }
}

// A saved reply is its own outbox entry. Claim only that message and fence stale attempts.
export async function deliver(shop, conversation, message, transport = resend) {
  const now = new Date()
  const scope = { _id: shop._id, ownerId: shop.ownerId }
  const path = 'conversations.$[c].messages.$[m].'
  const update = (condition, fields) => Shop.updateOne(scope, { $set: fields }, {
    timestamps: false,
    arrayFilters: [{ 'c._id': conversation._id, 'c.verifiedAt': { $exists: true } }, { 'm._id': message._id, 'm.sender': 'owner', ...condition }],
  })
  if (!message?.emailStatus || now - message.createdAt >= retryWindow) return
  const claim = await update({
    'm.emailStatus': { $in: ['pending', 'failed'] },
    $or: [{ 'm.emailAttemptAt': { $exists: false } }, { 'm.emailAttemptAt': { $lte: new Date(now - lease) } }, { 'm.emailStatus': 'failed' }],
  }, { [path + 'emailAttemptAt']: now, [path + 'emailStatus']: 'pending' })
  if (!claim.modifiedCount) return
  let status = 'failed'
  try {
    const base = origin()
    const token = continuation(shop.publicWidgetId, conversation._id)
    if (digest(token) !== conversation.continuationHash) throw Error()
    const url = `${base}/conversation#${shop.publicWidgetId}.${conversation._id}.${token}`
    await transport({ to: conversation.replyEmail, key: 'reply-' + message._id, subject: 'New reply on ShopReply',
      text: `${message.emailShopName}\n\n${message.text}\n\nContinue conversation on ShopReply (do not reply by email):\n${url}\n\nKeep this private link to yourself.` })
    status = 'sent'
  } catch { /* Never log recipient, provider output or link. */ }
  await update({ 'm.emailAttemptAt': now }, { [path + 'emailStatus']: status })
  message.emailStatus = status
  message.emailAttemptAt = now
}

const resendLimit = 3
const resendInterval = 60_000

export function verificationView(thread) {
  if (!thread.emailConsentAt) return undefined
  if (thread.verifiedAt) return { state: 'verified' }
  const elapsed = Date.now() - (thread.verificationAttemptAt || thread.emailConsentAt)
  return {
    state: thread.verificationExpiresAt > new Date() ? 'pending' : 'expired',
    retryAfter: Math.max(0, Math.ceil((resendInterval - elapsed) / 1000)),
    remaining: Math.max(0, resendLimit - (thread.verificationResends || 0)),
  }
}

// Only the original widget session may resend, and only to the original consenting address.
export async function resendVerification(widget, id, token, transport) {
  const scope = { publicWidgetId: widget, widgetEnabled: true, callbackRequestsEnabled: true }
  const access = { _id: id, tokenHash: digest(token), emailConsentAt: { $exists: true } }
  const shop = await Shop.findOne({ ...scope, conversations: { $elemMatch: access } })
    .select('conversations.$').lean()
  const thread = shop?.conversations[0]
  if (!thread?.replyEmail) return null
  const view = verificationView(thread)
  if (view.state === 'verified' || !view.remaining || view.retryAfter) return view
  if (!emailConfiguration(process.env, transport).ready) return { ...view, state: 'unavailable' }

  const now = new Date()
  const claim = await Shop.updateOne({
    ...scope, conversations: { $elemMatch: {
      ...access, verifiedAt: { $exists: false }, verificationHash: thread.verificationHash,
      verificationAttemptAt: thread.verificationAttemptAt || { $exists: false },
      verificationResends: thread.verificationResends || { $exists: false },
    } },
  }, {
    $set: { 'conversations.$.verificationAttemptAt': now },
    $inc: { 'conversations.$.verificationResends': 1 },
  })
  if (!claim.modifiedCount) return { ...view, retryAfter: 60 }
  const fresh = verification(thread.replyEmail)
  const attempt = (thread.verificationResends || 0) + 1
  const state = await invite(widget, id, fresh, transport, 'verify-' + id + '-' + attempt)
  // Leave the earlier link usable if the provider rejected the new email.
  if (state === 'pending') {
    const updated = await Shop.updateOne({
      ...scope, conversations: { $elemMatch: {
        ...access, verifiedAt: { $exists: false }, verificationAttemptAt: now,
      } },
    }, { $set: {
      'conversations.$.verificationHash': fresh.fields.verificationHash,
      'conversations.$.verificationExpiresAt': fresh.fields.verificationExpiresAt,
    } })
    if (!updated.modifiedCount) return { state: 'refresh' }
  }
  return { state, retryAfter: 60, remaining: resendLimit - attempt, attempted: true }
}
