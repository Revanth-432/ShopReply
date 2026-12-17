import { createHash, createHmac, randomBytes } from 'node:crypto'
import Shop from '../models/Shop.js'

const retryWindow = 23 * 60 * 60 * 1000
const lease = 60_000
export const digest = token => createHash('sha256').update(token).digest('hex')

function continuation(widget, id) {
  return createHmac('sha256', process.env.SHOPREPLY_EMAIL_SECRET).update(`continue:${widget}:${id}`).digest('hex')
}

export function origin() {
  const url = new URL(process.env.SHOPREPLY_PUBLIC_URL)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname))) throw Error()
  if (!(process.env.SHOPREPLY_EMAIL_SECRET?.length >= 32)) throw Error()
  return url.origin
}

export async function resend({ to, subject, text, key }) {
  const { RESEND_API_KEY, SHOPREPLY_EMAIL_FROM: from } = process.env
  if (!RESEND_API_KEY || !from) throw Error()
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify({ from, to: [to], subject, text }),
  })
  if (!response.ok || !(await response.json()).id) throw Error()
}

export function verification(to) {
  const token = randomBytes(32).toString('hex')
  return {
    token, fields: { replyEmail: to, emailConsentAt: new Date(), verificationHash: digest(token), verificationExpiresAt: new Date(Date.now() + 900000) },
  }
}

export async function invite(widget, id, invite, transport = resend) {
  try {
    const url = `${origin()}/verify-email#${widget}.${id}.${invite.token}`
    await transport({ to: invite.fields.replyEmail, key: 'verify-' + id, subject: 'Confirm email for ShopReply',
      text: `Confirm this address to receive future shop replies within one conversation. This link expires in 15 minutes. If you did not request this, ignore this email.\n\n${url}` })
    return 'pending'
  } catch { return 'failed' }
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
