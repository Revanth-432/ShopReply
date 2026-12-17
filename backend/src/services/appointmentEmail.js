import { createHash, createHmac } from 'node:crypto'
import Shop from '../models/Shop.js'
import { digest, origin, resend, verification } from './conversationEmail.js'

const leaseMs = 60_000
const retryWindowMs = 23 * 3600_000

export function appointmentTokenHash(widgetId, token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null
  return createHash('sha256').update(`appointment:${widgetId}:${token}`).digest('hex')
}

// Only opt-ins use a reproducible receipt. Neither the original random browser
// credential nor the final status token is persisted.
export function receiptToken(widget, item) {
  const token = createHmac('sha256', process.env.SHOPREPLY_EMAIL_SECRET)
    .update(`appointment-receipt:${widget}:${item._id}:${item.submissionTokenHash}`).digest('hex')
  if (item.statusTokenHash && appointmentTokenHash(widget, token) !== item.statusTokenHash) throw Error()
  return token
}

export function prepareNotification(widget, id, address, submissionTokenHash) {
  const base = origin()
  const { token, fields: { replyEmail, ...fields } } = verification(address)
  const statusToken = receiptToken(widget, { _id: id, submissionTokenHash })
  return {
    statusToken,
    fields: { ...fields, notificationEmail: replyEmail, submissionTokenHash, statusTokenHash: appointmentTokenHash(widget, statusToken) },
    async invite(transport = resend) {
      try {
        await transport({ to: address, key: 'appointment-verify-' + id, subject: 'Confirm appointment emails',
          text: `Confirm this address to receive the shop’s decision for one appointment request. The link expires in 15 minutes. Ignore this email if you did not request it.\n\n${base}/verify-appointment-email#${widget}.${id}.${token}` })
        return 'pending'
      } catch { return 'failed' }
    },
  }
}

export function notificationView(item) {
  if (!item.notificationEmail) return {}
  if (!item.verifiedAt) return { emailStatus: item.verificationExpiresAt > new Date() ? 'unverified' : 'expired' }
  if (item.status === 'Pending') return { emailStatus: 'verified' }
  const stale = Date.now() - (item.emailAttemptAt || item.statusUpdatedAt) >= leaseMs
  const retryable = item.emailStatus === 'failed' || (item.emailStatus !== 'sent' && stale)
  return {
    emailStatus: retryable ? 'failed' : item.emailStatus || 'pending',
    canRetryEmail: retryable && (!item.emailFirstAttemptAt || Date.now() - item.emailFirstAttemptAt < retryWindowMs),
  }
}

// Decision and verification can arrive in either order. Claim the saved
// decision atomically so concurrent requests cannot dispatch it twice.
export async function notifyDecision(shop, item, transport = resend) {
  if (!item.verifiedAt || item.status === 'Pending' || !item.notificationEmail) return
  const now = new Date()
  const scope = { _id: shop._id, publicWidgetId: shop.publicWidgetId }
  const match = { _id: item._id, status: item.status, verifiedAt: item.verifiedAt }
  const path = 'appointmentRequests.$.'
  const claimed = await Shop.findOneAndUpdate({
    ...scope, appointmentRequests: { $elemMatch: {
      ...match,
      $and: [
        { $or: [{ emailFirstAttemptAt: { $exists: false } }, { emailFirstAttemptAt: { $gt: new Date(now - retryWindowMs) } }] },
        { $or: [{ emailStatus: { $exists: false } }, { emailStatus: 'failed' },
          { emailStatus: 'pending', emailAttemptAt: { $lte: new Date(now - leaseMs) } }] },
      ],
    } },
  }, { $set: {
    [path + 'emailStatus']: 'pending', [path + 'emailAttemptAt']: now,
    [path + 'emailFirstAttemptAt']: item.emailFirstAttemptAt || now,
    [path + 'emailShopName']: item.emailShopName || shop.shopName,
  } }, { returnDocument: 'after', timestamps: false, projection: { appointmentRequests: 1, reservedSlots: 1 } })
  if (!claimed) return
  const saved = claimed.appointmentRequests.id(item._id)
  let status = 'failed'
  try {
    const reserved = saved.availabilityManaged && claimed.reservedSlots.some(slot =>
      slot.requestId.equals(saved._id) && slot.slotStart.getTime() === saved.preferredAt.getTime())
    const decision = saved.status === 'Declined' ? 'The shop declined your request.'
      : reserved ? 'Your appointment is confirmed and your slot is reserved.'
        : 'The shop accepted your request. No slot was reserved.'
    const time = saved.preferredAt.toLocaleString('en-GB', { timeZone: saved.timezone, dateStyle: 'medium', timeStyle: 'short' })
    const url = `${origin()}/appointment-status#${shop.publicWidgetId}.${receiptToken(shop.publicWidgetId, saved)}`
    await transport({
      to: saved.notificationEmail, key: `appointment-${saved._id}-${saved.status}`,
      subject: 'Appointment request update',
      text: `${saved.emailShopName}\n${saved.service} · ${time} (${saved.timezone})\n\n${decision}\n\nCheck appointment status (private link):\n${url}`,
    })
    status = 'sent'
  } catch { /* Never log provider payloads or credentials. */ }
  await Shop.updateOne({ ...scope, appointmentRequests: { $elemMatch: { ...match, emailAttemptAt: now } } },
    { $set: { [path + 'emailStatus']: status } }, { timestamps: false })
  item.emailStatus = status
  item.emailAttemptAt = now
  item.emailFirstAttemptAt = saved.emailFirstAttemptAt
}

export async function verifyAppointmentEmail(widget, id, token, transport) {
  const shop = await Shop.findOneAndUpdate({
    publicWidgetId: widget, appointmentRequests: { $elemMatch: {
      _id: id, verificationHash: digest(token), verificationExpiresAt: { $gt: new Date() }, emailConsentAt: { $exists: true },
    } },
  }, {
    $set: { 'appointmentRequests.$.verifiedAt': new Date() },
    $unset: { 'appointmentRequests.$.verificationHash': 1, 'appointmentRequests.$.verificationExpiresAt': 1 },
  }, { returnDocument: 'after', projection: { shopName: 1, publicWidgetId: 1, appointmentRequests: 1 } })
  if (!shop) return false
  await notifyDecision(shop, shop.appointmentRequests.id(id), transport).catch(() => {})
  return true
}
