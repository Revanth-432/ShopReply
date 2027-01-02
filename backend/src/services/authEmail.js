import { randomUUID } from 'node:crypto'
import { emailConfiguration, origin, resend } from './conversationEmail.js'

const notices = {
  signup: ['Verify your email', 'Enter this code to finish creating your ShopReply account.'],
  verify: ['Verify your owner email', 'Enter this code in Account & Security to verify your address.'],
  legacy: ['Verify your owner email', 'Enter this code after your password to verify your existing ShopReply account. Never share it.'],
  reset: ['Reset your password', 'Use this private link to choose a new ShopReply password.'],
  changed: ['Password updated', 'Your ShopReply password was updated. Other sessions have been signed out.'],
  linked: ['Google account connected', 'You can now sign in to ShopReply with your connected Google account.'],
  unlinked: ['Google account disconnected', 'Google sign-in was removed from your ShopReply account.'],
}

export function mailAvailable(app) {
  const settings = emailConfiguration(process.env, app.locals.authMailTransport)
  return settings.ready && !(settings.local && process.env.NODE_ENV === 'production')
}

const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')

export function authEmail(purpose, to, value) {
  const [title, body] = notices[purpose]
  const reset = purpose === 'reset'
  const link = reset ? origin() + '/reset-password#' + value : ''
  const expiry = value ? 'Expires in ' + (reset ? '15' : '5') + ' minutes. Use it once.' : ''
  const advice = value ? 'If you didn’t request this, ignore this email. Do not forward it.'
    : 'If this wasn’t you, open ShopReply directly, secure your email and reset your password immediately.'
  const action = reset ? `<a href="${escape(link)}" style="background:#92532a;color:white;display:inline-block;padding:13px 22px;border-radius:6px;text-decoration:none">Reset password</a>`
    : value ? `<strong style="font-size:32px;letter-spacing:6px;color:#92532a">${value}</strong>` : ''
  const text = ['ShopReply', title, body, link || value, expiry, advice].filter(Boolean).join('\n\n')
  const html = `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1">
    <body style="margin:0;padding:24px 12px;background:#f7f5f2;color:#1d1a17;font:16px/1.55 Arial,sans-serif">
    <main style="max-width:480px;margin:auto;background:white;border-top:4px solid #b47746;padding:28px">
      <b style="font-size:22px;color:#92532a">ShopReply</b><h1 style="line-height:1.1;font-size:29px">${escape(title)}</h1>
      <p>${escape(body)}</p>${action}<p>${expiry}</p>
      <p style="border-top:1px solid #e5ddd5;padding-top:18px;color:#62554b;font-size:14px">${escape(advice)}</p>
    </main></body></html>`
  return { to, subject: 'ShopReply · ' + title, key: 'auth-' + randomUUID(), text, html }
}

// Keep delivery latency and recipient-specific failures out of public account lookups.
export async function notify(app, purpose, to, value) {
  try {
    if (!mailAvailable(app)) throw Error()
    await (app.locals.authMailTransport || resend)(authEmail(purpose, to, value))
  } catch {
    console.warn('Owner authentication email unavailable.')
  }
}

