import { createHmac, randomInt } from 'node:crypto'
import { z } from 'zod'
import Shop from '../models/Shop.js'
import { origin, resend } from './conversationEmail.js'

function codeHash(ownerId, email, code) {
  return createHmac('sha256', process.env.SHOPREPLY_EMAIL_SECRET)
    .update(JSON.stringify(['owner-alert', ownerId, email, code])).digest('hex')
}

export async function alertSettings({ ownerId, email }) {
  const shop = await Shop.findOne({ ownerId }).select('ownerAlert').lean()
  const alert = shop?.ownerAlert
  if (alert?.email !== email) return 'off'
  if (alert.verifiedAt) return 'enabled'
  return alert.expiresAt > new Date() ? 'pending' : 'off'
}

export async function requestAlertCode({ ownerId, email }, transport = resend) {
  // Sign-in alone does not prove control of the mailbox.
  origin()
  z.string().max(254).email().parse(email)
  const code = String(randomInt(10000000, 100000000))
  const hash = codeHash(ownerId, email, code)
  const result = await Shop.updateOne({ ownerId, 'ownerAlert.verifiedAt': { $exists: false } }, {
    $set: { ownerAlert: { email, codeHash: hash, expiresAt: new Date(Date.now() + 15 * 60_000) } },
  })
  if (!result.matchedCount) return false
  try {
    await transport({
      to: email, key: 'owner-verify-' + hash, subject: 'Verify ShopReply owner alerts',
      text: `Your verification code is ${code}. Enter it in the dashboard within 15 minutes to enable new conversation alerts. If you didn’t request this, ignore this email.`,
    })
    return true
  } catch {
    await Shop.updateOne({ ownerId, 'ownerAlert.codeHash': hash }, { $unset: { ownerAlert: 1 } })
    throw new Error('Verification unavailable')
  }
}

export async function verifyAlertCode({ ownerId, email }, code) {
  if (typeof code !== 'string' || !/^\d{8}$/.test(code)) return false
  const result = await Shop.updateOne({
    ownerId, 'ownerAlert.email': email, 'ownerAlert.codeHash': codeHash(ownerId, email, code),
    'ownerAlert.expiresAt': { $gt: new Date() },
  }, {
    $set: { 'ownerAlert.verifiedAt': new Date() },
    $unset: { 'ownerAlert.codeHash': 1, 'ownerAlert.expiresAt': 1 },
  })
  return result.modifiedCount === 1
}

export async function sendOwnerAlert(alert, conversationId, transport = resend) {
  if (!alert?.verifiedAt || !alert.email) return
  await transport({
    to: alert.email, key: 'owner-handoff-' + conversationId,
    subject: 'New Ask a person conversation',
    text: `A new conversation is waiting in ShopReply. Sign in and open Leads to review it.\n\nOpen dashboard:\n${origin()}/`,
  })
}
