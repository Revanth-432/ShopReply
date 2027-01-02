import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { rateLimit } from 'express-rate-limit'
import { OAuth2Client } from 'google-auth-library'
import { z } from 'zod'
import User from '../models/User.js'
import Challenge from '../models/AuthChallenge.js'
import { mailAvailable, notify } from './authEmail.js'

const google = new OAuth2Client()
const minute = 60_000
const opaque = () => randomBytes(32).toString('hex')
const digest = value => createHash('sha256').update(value).digest('hex')
const address = value => typeof value === 'string' ? value.trim().toLowerCase() : ''
const validEmail = z.email().max(254)
const googleId = () => process.env.GOOGLE_AUTH_ENABLED === 'true' && process.env.GOOGLE_CLIENT_ID?.trim() || ''
const otpSecret = () => process.env.AUTH_OTP_SECRET?.trim() || ''
const challengeDigest = (purpose, id, code) => createHmac('sha256', otpSecret()).update([purpose,id,code].join(':')).digest('hex')
const unavailable = 'Owner email is unavailable. Try again later or sign in with a password.'
const invalidCode = 'The code is incorrect, expired or no longer usable. Request a new code if needed.'
const invalidReset = 'This reset link is invalid or expired. Request a new link.'
const invalidGoogle = 'Google could not verify this sign-in. Please try again.'
const current = user => ({ _id: user._id, ...versionFilter(user.sessionVersion) })
const versionFilter = version => version ? { sessionVersion: version } : { sessionVersion: { $in: [0, null] } }
const clearReset = { resetDigest: 1, resetExpiresAt: 1 }
const publicUser = user => ({ email: user.email })
const describe = user => ({ email: user.email, verified: !!user.emailVerifiedAt, google: !!user.googleSub, password: !!user.passwordHash })

function check(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { authStatus: status })
}

function route(handler) {
  return async (req, res) => {
    try { await handler(req, res) }
    catch (error) {
      if (error.authStatus) return res.status(error.authStatus).json({ error: error.message })
      if (error.code === 11000) return res.status(409).json({ error: 'This account is already registered. Sign in to continue.' })
      res.status(503).json({ error: 'Authentication is temporarily unavailable. Please try again.' })
    }
  }
}

// Prehash new credentials to retain all 128 characters beyond bcrypt’s byte cap.
// Legacy hashes continue to use the original comparison.
const passwordInput = password => createHash('sha256').update('shopreply-password-v1\0').update(password).digest('base64')
const hashPassword = password => bcrypt.hash(passwordInput(password), 12)
function validatePassword(password, confirmation) {
  check(typeof password === 'string' && password.length >= 8 && password.length <= 128, 'Password must be between 8 and 128 characters.')
  check(password === confirmation, 'Passwords do not match.')
}
async function matches(user, value) {
  if (typeof value !== 'string' || value.length > 128) return false
  const hash = user?.passwordHash
  if (!hash) { await hashPassword(value); return false }
  return bcrypt.compare(user.passwordFormat === 'sha256-bcrypt' ? passwordInput(value) : value, hash)
}

async function issueCode(app, purpose, email, fields, eligible) {
  check(otpSecret().length >= 32 && mailAvailable(app), unavailable, 503)
  const code = randomInt(1_000_000).toString().padStart(6,'0')
  const challengeId = opaque()
  const key = digest(purpose + ':' + email)
  const now = Date.now()
  try {
    await Challenge.replaceOne({ _id: key, resendAt: { $lte: new Date(now) } }, {
      _id: key, purpose, email, challengeId, ...fields,
      // Decoy challenges enforce the same cooldown without a usable code.
      digest: eligible ? challengeDigest(purpose, challengeId, code) : opaque(),
      attempts: 0, expiresAt: new Date(now + 5 * minute), resendAt: new Date(now + minute),
    }, { upsert: true })
  } catch (error) {
    if (error.code === 11000) check(false, 'Wait 60 seconds between code requests.', 429)
    throw error
  }
  if (eligible) void notify(app, purpose, email, code)
  return { challengeId, retryAfter: 60, message: 'If eligible, check your email for a code. Delivery may take a minute.' }
}

async function consumeCode(body, purpose, user) {
  const { challengeId, code } = body
  check(otpSecret().length >= 32, unavailable, 503)
  check(typeof challengeId === 'string' && /^[a-f0-9]{64}$/.test(challengeId) && typeof code === 'string' && /^\d{6}$/.test(code), invalidCode)
  const filter = { purpose, challengeId, expiresAt: { $gt: new Date() }, attempts: { $lt: 5 },
    ...(user && { userId: user._id, version: user.sessionVersion }) }
  const expected = challengeDigest(purpose, challengeId, code)
  // A successful match and its removal are a single database operation.
  const found = await Challenge.findOneAndDelete({ ...filter, digest: expected })
  if (!found) await Challenge.updateOne({ ...filter, digest: { $ne: expected } }, { $inc: { attempts: 1 } })
  check(found, invalidCode)
  return found
}

function throttle(limit, keyGenerator, windowMs = 15 * minute) {
  return rateLimit({ windowMs, limit, keyGenerator, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Too many attempts. Please try again later.' } })
}

export function installOwnerAuth(app, { requireOwner, requireCsrf, requireDatabase, loginLimiter, setSessionOwner, endSession }) {
  const byIp = throttle(40)
  const recoveryIp = throttle(20)
  const googleIp = throttle(35)
  const accountIp = throttle(30)
  const byAccount = throttle(6, req => digest(req.owner?.email || address(req.body?.email)), 10 * minute)
  const byChallenge = throttle(8, req => digest(String(req.body?.challengeId || '')))
  const sensitive = throttle(12, req => req.session.ownerId)
  function post(path, guards, handler) {
    const limit = path.startsWith('google') ? googleIp : guards.includes(requireOwner) ? accountIp
      : path === 'forgot' || path.startsWith('reset') ? recoveryIp : byIp
    app.post('/api/auth/' + path, requireCsrf, requireDatabase, limit, ...guards, route(handler))
  }
  const owner = [requireOwner, sensitive]
  async function complete(req, res, user, created = false, method = 'password') {
    await setSessionOwner(req, user, req.body.remember === true, method)
    res.status(created ? 201 : 200).json({ user: publicUser(user), created })
  }
  app.get('/api/auth/options', (req, res) => res.json({ googleClientId: googleId() }))
  app.get('/api/auth/security', requireOwner, (req, res) => res.json(describe(req.owner)))

  post('login', [loginLimiter], async (req,res) => {
    const user = await User.findOne({ email: address(req.body.email) })
    check(await matches(user, req.body.password), 'Email or password is incorrect.', 401)
    if (!user.emailVerifiedAt) {
      const challenge = await issueCode(app,'legacy',user.email,{userId:user._id,version:user.sessionVersion},true)
      return res.status(202).json({...challenge,message:'Verify this email once to finish signing in. Check your inbox for the code.'})
    }
    await complete(req,res,user)
  })
  post('login/verify', [byChallenge], async (req,res) => {
    const pending = await consumeCode(req.body,'legacy')
    const user = await User.findOneAndUpdate({
      _id:pending.userId, email:pending.email, emailVerifiedAt:null, ...versionFilter(pending.version),
    }, { $set:{emailVerifiedAt:new Date()} }, {returnDocument:'after'})
    check(user,invalidCode)
    await complete(req,res,user)
  })
  post('register', [throttle(10), byAccount], async (req,res) => {
    const email = address(req.body.email)
    check(validEmail.safeParse(email).success, 'Enter a valid email address.')
    validatePassword(req.body.password, req.body.confirmation ?? req.body.password)
    const passwordHash = await hashPassword(req.body.password)
    const existing = await User.exists({ email })
    res.status(202).json(await issueCode(app, 'signup', email, { passwordHash }, !existing))
  })
  post('register/verify', [byChallenge], async (req,res) => {
    const pending = await consumeCode(req.body, 'signup')
    check(!pending.googleSub || googleId(), 'Google sign-in is not configured.', 503)
    const user = await User.create({ email: pending.email, emailVerifiedAt: new Date(),
      ...(pending.googleSub ? { googleSub: pending.googleSub, termsAcceptedAt: new Date() }
        : { passwordHash: pending.passwordHash, passwordFormat: 'sha256-bcrypt' }) })
    await complete(req,res,user,true,pending.googleSub ? 'google' : 'password')
  })
  post('email', [...owner,byAccount], async (req,res) => {
    const user = req.owner
    check(!user.emailVerifiedAt && await matches(user, req.body.currentPassword), 'Check your current password and email status.')
    res.status(202).json(await issueCode(app,'verify',user.email,{ userId:user._id, version:user.sessionVersion },true))
  })
  post('email/verify', [...owner,byChallenge], async (req,res) => {
    await consumeCode(req.body, 'verify', req.owner)
    const user = await User.findOneAndUpdate(current(req.owner), { $set: { emailVerifiedAt: new Date() } }, { returnDocument: 'after' })
    check(user,'Sign in again.',401)
    res.json(describe(user))
  })

  post('forgot', [throttle(5, req => digest(address(req.body?.email)))], async (req,res) => {
    check(mailAvailable(app), unavailable, 503)
    const email = address(req.body.email)
    check(validEmail.safeParse(email).success, 'Enter a valid email address.')
    const token = opaque()
    const user = await User.findOneAndUpdate({ email, passwordHash: { $type: 'string' }, emailVerifiedAt: { $type: 'date' } },
      { $set: { resetDigest: digest(token), resetExpiresAt: new Date(Date.now() + 15 * minute) } })
    res.status(202).json({ message: 'If this address has a verified password account, check your inbox for a reset link.' })
    if (user) void notify(app, 'reset', email, token)
  })
  function resetFilter(token) {
    check(typeof token === 'string' && /^[a-f0-9]{64}$/.test(token), invalidReset)
    return { resetDigest: digest(token), resetExpiresAt: { $gt: new Date() } }
  }
  post('reset/check', [], async (req,res) => {
    check(await User.exists(resetFilter(req.body.token)), invalidReset)
    res.json({ valid: true })
  })
  post('reset', [throttle(10)], async (req,res) => {
    const { token, password, confirmation } = req.body
    validatePassword(password, confirmation)
    check(await User.exists(resetFilter(token)), invalidReset)
    const passwordHash = await hashPassword(password)
    const user = await User.findOneAndUpdate(resetFilter(token), {
      $set: { passwordHash, passwordFormat: 'sha256-bcrypt', passwordChangedAt: new Date() },
      $unset: clearReset, $inc: { sessionVersion: 1 },
    })
    check(user, invalidReset)
    void notify(app,'changed',user.email)
    await endSession(req,res)
    res.json({ ok: true })
  })

  // Password owners prove their current password on the actual mutation.
  // A Google-only owner must have just proved the linked subject, never just a mailbox code.
  async function proveOwner(req) {
    if (req.owner.passwordHash) {
      check(await matches(req.owner, req.body.currentPassword), 'Enter your current password.', 403)
    } else {
      check(req.owner.googleSub && req.session.authMethod === 'google' &&
        Date.now() - req.session.authenticatedAt < 5 * minute, 'Verify your Google account again first.', 403)
    }
  }
  async function change(req,res,set,unset,notice) {
    const user = await User.findOneAndUpdate(current(req.owner), {
      ...(set && { $set: set }), $unset: { ...clearReset, ...unset }, $inc: { sessionVersion: 1 },
    }, { returnDocument: 'after' })
    check(user, 'Sign in again.', 401)
    void notify(app,notice,user.email)
    await setSessionOwner(req,user,req.session.remember,'password')
    res.json(describe(user))
  }
  post('password', owner, async (req,res) => {
    await proveOwner(req)
    const { password, confirmation } = req.body
    validatePassword(password, confirmation)
    await change(req,res,{ passwordHash: await hashPassword(password), passwordFormat:'sha256-bcrypt',
      passwordChangedAt: new Date() }, {}, 'changed')
  })
  post('logout-all', owner, async (req,res) => {
    await proveOwner(req)
    const revoked = await User.updateOne(current(req.owner), { $inc: { sessionVersion: 1 }, $unset: clearReset })
    check(revoked.modifiedCount === 1, 'Sign in again.', 401)
    await endSession(req,res)
    res.json({ ok:true })
  })
  post('google/unlink', owner, async (req,res) => {
    check(req.owner.passwordHash && req.owner.emailVerifiedAt && req.owner.googleSub,
      'Verify your email and set a password before disconnecting Google.')
    await proveOwner(req)
    await change(req,res,null,{ googleSub:1 },'unlinked')
  })

  post('google/nonce', [], async (req,res) => {
    check(googleId(), 'Google sign-in is not configured.', 503)
    const nonce = opaque()
    // Bind even anonymous sign-in to the browser's signed CSRF cookie.
    await Challenge.create({ _id: digest(nonce), purpose: 'google', challengeId: opaque(),
      digest: digest(req.get('X-CSRF-Token') + ':' + (req.session.ownerId || '')),
      expiresAt: new Date(Date.now() + 5 * minute) })
    res.json({ nonce })
  })

  async function googleIdentity(req) {
    const audience = googleId()
    check(audience, 'Google sign-in is not configured.', 503)
    const { credential } = req.body
    check(typeof credential === 'string' && credential.length > 0 && credential.length < 8192, invalidGoogle)
    let claims
    try {
      const ticket = await (app.locals.googleVerifier || google).verifyIdToken({ idToken: credential, audience })
      claims = ticket.getPayload()
    } catch { check(false, invalidGoogle) }
    check(claims && ['accounts.google.com','https://accounts.google.com'].includes(claims.iss) &&
      claims.aud === audience && Number.isFinite(claims.exp) && claims.exp * 1000 > Date.now() &&
      claims.email_verified === true && validEmail.safeParse(claims.email).success &&
      typeof claims.sub === 'string' && claims.sub.length > 0 && claims.sub.length <= 255 &&
      typeof claims.nonce === 'string' && /^[a-f0-9]{64}$/.test(claims.nonce), invalidGoogle)
    const used = await Challenge.findOneAndDelete({
      _id: digest(claims.nonce), purpose:'google', expiresAt:{ $gt:new Date() },
      digest: digest(req.get('X-CSRF-Token') + ':' + (req.session.ownerId || '')),
    })
    check(used, 'Google sign-in expired. Please try again.')
    return { googleSub: claims.sub, email: address(claims.email),
      authoritative: address(claims.email).endsWith('@gmail.com') || !!claims.hd }
  }

  post('google', [throttle(15)], async (req,res) => {
    const { googleSub, email, authoritative } = await googleIdentity(req)
    const user = await User.findOne({ googleSub })
    if (user) return complete(req,res,user,false,'google')
    check(!await User.exists({ email }),
      'This email already has a ShopReply account. Sign in with its password, then open Profile → Account & Security and link Google using the same email.',409)
    check(req.body.acceptTerms === true, 'Choose Create an account and confirm the terms to sign up with Google.',409)
    if (!authoritative) {
      // Google may not control a third-party mailbox. Require direct proof too.
      return res.status(202).json({ email, ...await issueCode(app,'signup',email,{googleSub},true) })
    }
    const created = await User.create({ email, googleSub, emailVerifiedAt:new Date(), termsAcceptedAt:new Date() })
    await complete(req,res,created,true,'google')
  })
  post('google/link', owner, async (req,res) => {
    check(req.owner.passwordHash && req.owner.emailVerifiedAt && !req.owner.googleSub,
      'Verify your owner email first and check your Google connection.')
    await proveOwner(req)
    const { googleSub, email } = await googleIdentity(req)
    check(email === req.owner.email, 'Select Google with the same verified email as your owner account.',403)
    await change(req,res,{ googleSub },{},'linked')
  })
  post('google/reauth', owner, async (req,res) => {
    const { googleSub } = await googleIdentity(req)
    check(req.owner.googleSub === googleSub, 'Choose the connected Google account.',403)
    await setSessionOwner(req,req.owner,req.session.remember,'google')
    res.json(describe(req.owner))
  })
}

