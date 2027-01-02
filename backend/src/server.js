import { z } from 'zod'
import { alertSettings, requestAlertCode, sendOwnerAlert, verifyAlertCode } from './services/ownerAlerts.js'
import { appointmentTokenHash, notificationView, notifyDecision, prepareNotification, receiptToken, verifyAppointmentEmail } from './services/appointmentEmail.js'
import { digest as hashConversationToken, deliver, deliveryView, emailConfiguration, invite, resendVerification, verification, verificationView, verify } from './services/conversationEmail.js'
import { installOwnerAuth } from './services/ownerAuth.js'
import AuthChallenge from './models/AuthChallenge.js'
import MongoStore from 'connect-mongo'
import dotenv from 'dotenv'
import express from 'express'
import { rateLimit } from 'express-rate-limit'
import session from 'express-session'
import mongoose from 'mongoose'
import { ChatGoogleGenerativeAI } from '@langchain/google-genai'
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import CatalogueItem from './models/CatalogueItem.js'
import KnowledgeGap from './models/KnowledgeGap.js'
import Shop, { faqLimit } from './models/Shop.js'
import { shopWarnings } from './services/shopWarnings.js'
import User from './models/User.js'
import { draftFollowUp, LeadReview, loadCallbackExcerpt, suggestLead, validLeadEdit } from './services/leadAgent.js'
import { chatGraph } from './services/chatGraph.js'
import { mixedQuestion } from './services/mixedChat.js'
import { benefitConditions, collectEvidence, corroboratedPolicy, introduction } from './services/previewReasoning.js'
import { hybridEvidence } from './services/multilingualSearch.js'
import { reviewPolicy, rewriteQuestion, citationsFor, matchingTopic, policyConflict } from './services/policySearch.js'
import { chatUsage, readChatUsage } from './services/chatUsage.js'
import { scheduleIndexing, indexSummary } from './services/publicationIndex.js'
import { replyWording } from './services/ownerAgentLanguage.js'
import { businessTurn, suggestRate, combinedFacts, statedUse } from './services/businessReasoning.js'
import { priceSubject } from './services/businessFacts.js'
import { CatalogueItemInput, searchPublishedCatalogue } from './services/catalogue.js'
import { approvedSummaryMessages, ConversationSummaryInput, loadSummaryExcerpt, summarizeReviewedExcerpt } from './services/conversationSummary.js'
import { createKnowledgeGapOffer, KnowledgeGapInput, recordKnowledgeGap, reviewGapQuestion, validKnowledgeGapOffer } from './services/knowledgeGaps.js'
import { answerFromPublishedShop, answerFromShop, publishedTextAnswer, noKnowledgeAnswer } from './services/knowledgeSearch.js'
import { createOwnerAgent, runOwnerAgentWithFallback } from './services/ownerAgent.js'
import { createWidgetPilot, pilotReason } from './services/widgetPilot.js'
import { extractPdf, PdfUploadError, pdfUploadMessage } from './services/extractPdfText.js'

const backendDotenv = dotenv.config({ path: resolve(dirname(fileURLToPath(import.meta.url)), '../.env') })

const app = express()
const widgetPilot = createWidgetPilot()
const host = '127.0.0.1'
const port = Number(process.env.PORT) || 3001
const cookieName = 'shopreply.sid'
const csrfCookieName = 'shopreply.csrf'
const defaultShop = { shopName: 'Your shop', faqs: [] }
const publicWidgetUnavailable = 'This chat is unavailable right now.'
const widgetIdPattern = /^[a-f0-9]{32}$/i
const secureCookie = process.env.NODE_ENV === 'production'
const sessionSecret = process.env.SESSION_SECRET || randomBytes(48).toString('hex')
const pdfRawBodyErrors = new WeakSet()
const pdfRawBodyParser = express.raw({ type: () => true, limit: 10 * 1024 * 1024 })

if (secureCookie) app.set('trust proxy', 1)
// Parse larger owner FAQ lists and Unicode drafts only after auth and CSRF.
const shopJson = express.json({ limit: '1mb' })
const draftJson = express.json({ limit: '132kb' })
const standardJson = express.json({ limit: '32kb' })
app.use((req, res, next) => {
  const draft = (req.method === 'POST' && /^\/api\/knowledge-sources\/?$/i.test(req.path)) ||
    (req.method === 'PATCH' && /^\/api\/knowledge-sources\/[^/]+\/?$/i.test(req.path))
  const shop = req.method === 'PUT' && /^\/api\/shop\/?$/i.test(req.path)
  return draft || shop ? next() : standardJson(req, res, next)
})

class FailoverSessionStore extends session.Store {
  constructor() {
    super()
    this.activeStore = new session.MemoryStore()
  }

  setPersistentStore(store) {
    this.activeStore = store
    store.on('error', (error) => console.error('MongoDB session store error.'))
  }

  get(sid, callback) { this.activeStore.get(sid, callback) }
  set(sid, value, callback) { this.activeStore.set(sid, value, callback) }
  destroy(sid, callback) { this.activeStore.destroy(sid, callback) }
  touch(sid, value, callback) { this.activeStore.touch(sid, value, callback) }
}

const sessionStore = new FailoverSessionStore()

const sessionOptions = {
  name: cookieName,
  secret: sessionSecret,
  resave: false,
  saveUninitialized: false,
  store: sessionStore,
  cookie: { httpOnly: true, sameSite: 'lax', secure: secureCookie },
}
app.use(session(sessionOptions))

function databaseUnavailableMessage() {
  if (!process.env.MONGODB_URI?.trim()) return 'MongoDB is not connected. Add MONGODB_URI to backend/.env and restart the backend.'
  return 'MongoDB is not connected. Check MONGODB_URI in backend/.env and confirm the database is reachable.'
}

let storesReady = false

function requireDatabase(req, res, next) {
  if (!storesReady || mongoose.connection.readyState !== 1) return res.status(503).json({ error: databaseUnavailableMessage() })
  next()
}

async function sessionUser(req) {
  if (!req.session?.ownerId || req.session.expiresAt <= Date.now()) return null
  const user = await User.findById(req.session.ownerId)
  return user && user.sessionVersion === (req.session.version ?? 0) ? user : null
}

async function requireOwner(req, res, next) {
  try {
    if (req.session?.ownerId && mongoose.connection.readyState !== 1) return requireDatabase(req,res,next)
    req.owner = await sessionUser(req)
    if (!req.owner) return res.status(401).json({ error: 'Sign in to access your shop.' })
    next()
  } catch (error) { next(error) }
}

function validCsrfCookie(req) {
  const cookie = String(req.headers.cookie || '').split(';').map(part => part.trim())
    .find(part => part.startsWith(`${csrfCookieName}=`))
  const token = cookie?.slice(csrfCookieName.length + 1) || ''
  if (!/^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/.test(token)) return ''
  const [random, signature] = token.split('.')
  const expected = createHmac('sha256', sessionSecret).update(random).digest('base64url')
  return timingSafeEqual(Buffer.from(signature), Buffer.from(expected)) ? token : ''
}

function requireCsrf(req, res, next) {
  const sent = Buffer.from(req.get('x-csrf-token') || '')
  const cookie = Buffer.from(validCsrfCookie(req))
  if (!cookie.length || sent.length !== cookie.length || !timingSafeEqual(sent, cookie)) {
    return res.status(403).json({ code: 'CSRF_INVALID', error: 'Your session security token is missing or expired. Refresh and try again.' })
  }
  next()
}

function validateShopInput(body) {
  if (typeof body?.shopName !== 'string' || !body.shopName.trim()) return { error: 'Shop name is required and cannot be blank.' }
  if (!Array.isArray(body.faqs)) return { error: 'FAQs must be an array of question-and-answer pairs.' }
  const faqs = []
  const questions = new Map()
  const origins = []
  for (const [index, faq] of body.faqs.entries()) {
    if (!faq || typeof faq !== 'object' || Array.isArray(faq)) return { error: `FAQ ${index + 1} must contain a question and an answer.` }
    if (faq.question !== undefined && typeof faq.question !== 'string') return { error: `FAQ ${index + 1} question must be text.` }
    if (faq.answer !== undefined && typeof faq.answer !== 'string') return { error: `FAQ ${index + 1} answer must be text.` }
    const question = (faq.question || '').trim()
    const answer = (faq.answer || '').trim()
    if (!question && !answer) continue
    if (!question || !answer) return { error: `FAQ ${index + 1} must include both a question and an answer.` }
    const key = question.replace(/\s+/gu, ' ').toLowerCase()
    if (questions.has(key)) return { error: `FAQ ${index + 1} repeats the question in FAQ ${questions.get(key)}.` }
    if (faqs.length >= faqLimit()) return { error: `Save up to ${faqLimit()} FAQs per shop.` }
    questions.set(key, index + 1)
    origins.push(faq.previousIndex)
    faqs.push({ question, answer })
  }
  return { value: { shopName: body.shopName.trim(), faqs }, origins }
}

function validateKnowledgeSource(body, fromReply = false) {
  if (typeof body?.title !== 'string' || !body.title.trim()) return { error: 'A source title is required.' }
  const limit = fromReply ? 2000 : 120
  if (body.title.trim().length > limit) return { error: `Source titles can be up to ${limit} characters.` }
  if (typeof body?.content !== 'string' || !body.content.trim()) return { error: 'Source text is required.' }
  if (body.content.trim().length > 20000) return { error: 'Source text can be up to 20,000 characters.' }
  return { value: { title: body.title.trim(), content: body.content.trim() } }
}

function pdfUploadName(headerValue) {
  if (typeof headerValue !== 'string' || headerValue.length > 500) return ''
  let decoded
  try { decoded = decodeURIComponent(headerValue) } catch { return '' }
  return decoded.split(/[\\/]/).at(-1) || ''
}

function pdfSourceTitle(fileName) {
  const title = fileName.replace(/\.pdf$/i, '').trim().slice(0, 120)
  return title || 'PDF source'
}

function sendPdfUploadError(res, error) {
  if (error.code === 'BUSY') return res.status(503).json({ error: pdfUploadMessage(error.code) })
  if (error instanceof PdfUploadError) return res.status(error.code === 'TOO_LARGE' ? 413 : 400).json({ error: pdfUploadMessage(error.code) })
  return res.status(503).json({ error: 'Could not process the PDF right now. Please try again.' })
}

function safePdfErrorCode(error) {
  const value = error?.parserErrorType || error?.code || error?.type || error?.name || 'UNKNOWN'
  const code = String(value)
  return /^[A-Za-z0-9_.-]{1,64}$/.test(code) ? code : 'UNKNOWN'
}

function logPdfUploadDiagnostic(stage, req, error, receivedByteCount) {
  if (process.env.NODE_ENV === 'production') return
  const bodyLength = Buffer.isBuffer(req.body) ? req.body.length : undefined
  const reportedLength = Number.isSafeInteger(receivedByteCount) && receivedByteCount >= 0
    ? receivedByteCount
    : Number.isSafeInteger(error?.received) && error.received >= 0
      ? error.received
      : bodyLength ?? 0
  console.warn('[shopreply.pdf_upload_diagnostic]', JSON.stringify({
    stage,
    byteCount: reportedLength,
    parserCodeOrType: safePdfErrorCode(error),
  }))
}

function parsePdfRequestBody(req, res, next) {
  pdfRawBodyParser(req, res, (error) => {
    if (error) {
      pdfRawBodyErrors.add(error)
      logPdfUploadDiagnostic('raw_request_body', req, error)
      return next(error)
    }
    next()
  })
}

function faqPublicationKey(faq, index) {
  return createHash('sha256').update(`${index}\0${faq.question}\0${faq.answer}`).digest('hex')
}

// Existing keys include the row position. Carry an approval forward only
// for the same, unchanged saved pair. A newly added row has a null origin.
function remapPublications(shop, faqs, origins) {
  const approved = new Set(shop.publishedFaqKeys)
  const identity = faq => JSON.stringify([faq.question, faq.answer])
  const positions = new Map()
  shop.faqs.forEach((faq, index) => {
    const key = identity(faq)
    positions.set(key, positions.has(key) ? null : index)
  })
  return faqs.flatMap((faq, index) => {
    const previous = origins[index] === undefined ? positions.get(identity(faq)) : origins[index]
    if (!Number.isInteger(previous) || !shop.faqs[previous] ||
        identity(shop.faqs[previous]) !== identity(faq) || !approved.has(faqPublicationKey(faq, previous))) return []
    return [faqPublicationKey(faq, index)]
  })
}

// Guard both the view the owner selected from and the read-to-write race.
// Keep the existing JSON formats and support existing clients without a header.
const versionHeader = 'X-ShopReply-Shop-Version'
function shopVersion(shop) {
  return createHash('sha256').update(JSON.stringify([shop.shopName, shop.faqs, shop.publishedFaqKeys])).digest('hex')
}

function shopSnapshot(shop) {
  return {
    _id: shop._id, ownerId: shop.ownerId, shopName: shop.shopName, faqs: shop.faqs,
    $or: shop.publishedFaqKeys.length ? [{ publishedFaqKeys: shop.publishedFaqKeys }]
      : [{ publishedFaqKeys: [] }, { publishedFaqKeys: { $exists: false } }],
  }
}

function staleShop(res) {
  return res.status(409).json({ error: 'Your shop or FAQ selections changed. Refresh and review them before saving.' })
}

function isValidTimeZone(timezone) {
  if (typeof timezone !== 'string' || !timezone.trim() || timezone.length > 100) return false
  try { new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date()); return true } catch { return false }
}

export function parseFutureAppointment(dateValue, timeValue, timezone, now = new Date()) {
  if (typeof dateValue !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateValue)
    || typeof timeValue !== 'string' || !/^\d{2}:\d{2}$/.test(timeValue)
    || !isValidTimeZone(timezone)) return null
  const [year, month, day] = dateValue.split('-').map(Number)
  const [hour, minute] = timeValue.split(':').map(Number)
  const targetUtc = Date.UTC(year, month - 1, day, hour, minute)
  const utcDate = new Date(targetUtc)
  if (utcDate.getUTCFullYear() !== year || utcDate.getUTCMonth() !== month - 1 || utcDate.getUTCDate() !== day || hour > 23 || minute > 59) return null
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const asLocalUtc = (date) => {
    const parts = Object.fromEntries(formatter.formatToParts(date).map(({ type, value }) => [type, value]))
    return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute))
  }
  const firstGuess = targetUtc
  const instant = new Date(targetUtc - (asLocalUtc(new Date(firstGuess)) - firstGuess))
  if (asLocalUtc(instant) !== targetUtc || instant.getTime() <= now.getTime()) return null
  return instant
}

function validateWeeklyHours(value) {
  if (!Array.isArray(value) || value.length !== 7) return { error: 'Set working hours for all seven days.' }
  const seen = new Set()
  const weeklyHours = []
  for (const row of value) {
    if (!row || !Number.isInteger(row.dayOfWeek) || row.dayOfWeek < 0 || row.dayOfWeek > 6 || seen.has(row.dayOfWeek) || typeof row.enabled !== 'boolean') return { error: 'Working hours must contain one entry for each day.' }
    seen.add(row.dayOfWeek)
    const startTime = typeof row.startTime === 'string' ? row.startTime : ''
    const endTime = typeof row.endTime === 'string' ? row.endTime : ''
    if (row.enabled && (!/^([01]\d|2[0-3]):(00|30)$/.test(startTime) || !/^([01]\d|2[0-3]):(00|30)$/.test(endTime) || startTime >= endTime)) return { error: 'Choose working hours on a 30-minute grid with the end after the start.' }
    weeklyHours.push({ dayOfWeek: row.dayOfWeek, enabled: row.enabled, startTime: row.enabled ? startTime : '', endTime: row.enabled ? endTime : '' })
  }
  if (seen.size !== 7) return { error: 'Working hours must contain one entry for each day.' }
  return { value: weeklyHours.sort((a, b) => a.dayOfWeek - b.dayOfWeek) }
}

function getSlotLocalInfo(slotStart, timezone) {
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const parts = Object.fromEntries(formatter.formatToParts(slotStart).map(({ type, value }) => [type, value]))
  const date = `${parts.year}-${parts.month}-${parts.day}`
  const time = `${parts.hour}:${parts.minute}`
  const [year, month, day] = date.split('-').map(Number)
  return { date, time, dayOfWeek: new Date(Date.UTC(year, month - 1, day)).getUTCDay() }
}

function slotFitsSchedule(slotStart, timezone, weeklyHours) {
  if (!(slotStart instanceof Date) || !Number.isFinite(slotStart.getTime())) return null
  const local = getSlotLocalInfo(slotStart, timezone)
  const [hour, minute] = local.time.split(':').map(Number)
  if (minute % 30 !== 0) return null
  const startMinute = hour * 60 + minute
  const endMinute = startMinute + 30
  const endTime = `${String(Math.floor(endMinute / 60)).padStart(2, '0')}:${String(endMinute % 60).padStart(2, '0')}`
  const hours = weeklyHours.find((item) => item.dayOfWeek === local.dayOfWeek && item.enabled)
  if (!hours || local.time < hours.startTime || endTime > hours.endTime) return null
  return { ...local, endTime }
}

export function buildAvailableSlots(date, timezone, weeklyHours, reservedSlots, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return []
  const [year, month, day] = date.split('-').map(Number)
  const dateCheck = new Date(Date.UTC(year, month - 1, day))
  if (dateCheck.getUTCFullYear() !== year || dateCheck.getUTCMonth() !== month - 1 || dateCheck.getUTCDate() !== day) return []
  const dayOfWeek = dateCheck.getUTCDay()
  const hours = weeklyHours.find((item) => item.dayOfWeek === dayOfWeek && item.enabled)
  if (!hours) return []
  const startMinutes = Number(hours.startTime.slice(0, 2)) * 60 + Number(hours.startTime.slice(3))
  const endMinutes = Number(hours.endTime.slice(0, 2)) * 60 + Number(hours.endTime.slice(3))
  const reserved = new Set(reservedSlots.map((item) => new Date(item.slotStart).getTime()))
  const slots = []
  for (let minute = startMinutes; minute + 30 <= endMinutes; minute += 30) {
    const time = `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
    const slotStart = parseFutureAppointment(date, time, timezone, now)
    if (slotStart && !reserved.has(slotStart.getTime())) slots.push({ slotStart: slotStart.toISOString(), time })
  }
  return slots
}

export function checkShopAvailability(shop, { serviceChoice, serviceName, date, time }, now = new Date()) {
  const configuredService = shop.availabilityServiceName?.trim() || ''
  const timezone = shop.timezone || ''
  if (serviceChoice === 'ambiguous') {
    return { status: 'clarification', reason: 'service', serviceName: configuredService }
  }
  if (!configuredService) return { status: 'clarification', reason: 'noService' }
  if (serviceChoice === 'matched' && (!serviceName || serviceName.toLocaleLowerCase() !== configuredService.toLocaleLowerCase())) {
    return { status: 'clarification', reason: 'service', serviceName: configuredService }
  }
  if (!isValidTimeZone(timezone)) return { status: 'clarification', reason: 'noTimezone' }
  if (!date || !time) return { status: 'clarification', reason: 'dateTime', timezone }
  const preferredAt = parseFutureAppointment(date, time, timezone, now)
  if (!preferredAt) return { status: 'clarification', reason: 'future', timezone }
  if ((shop.reservedSlots || []).some((reservation) => new Date(reservation.slotStart).getTime() === preferredAt.getTime())) {
    return { status: 'booked', serviceName: configuredService, slotStart: preferredAt.toISOString(), timezone }
  }
  if (!slotFitsSchedule(preferredAt, timezone, shop.weeklyWorkingHours || [])) {
    return { status: 'outside_hours', serviceName: configuredService, slotStart: preferredAt.toISOString(), timezone }
  }
  const slot = buildAvailableSlots(date, timezone, shop.weeklyWorkingHours || [], shop.reservedSlots || [], now)
    .find((candidate) => candidate.time === time)
  if (!slot) return { status: 'outside_hours', serviceName: configuredService, slotStart: preferredAt.toISOString(), timezone }
  return { status: 'available', serviceName: configuredService, slotStart: slot.slotStart, timezone }
}

export function readOwnerAgentConfiguration(env = process.env, envFile = backendDotenv.parsed || {}) {
  const apiKey = typeof env.SHOPREPLY_AGENT_GEMINI_API_KEY === 'string' ? env.SHOPREPLY_AGENT_GEMINI_API_KEY.trim() : ''
  const configuredTimeout = Number(env.SHOPREPLY_AGENT_TIMEOUT_MS) || 4500
  const fileApiKeyConfigured = Boolean(envFile.SHOPREPLY_AGENT_GEMINI_API_KEY?.trim())
  const fileEnabled = typeof envFile.SHOPREPLY_AGENT_ENABLED === 'string' && envFile.SHOPREPLY_AGENT_ENABLED.trim().toLowerCase() === 'true'
  const enabled = typeof env.SHOPREPLY_AGENT_ENABLED === 'string' && env.SHOPREPLY_AGENT_ENABLED.trim().toLowerCase() === 'true'
  return {
    enabled,
    apiKeyConfigured: Boolean(apiKey),
    apiKey,
    envFileEnabled: fileEnabled,
    envFileApiKeyConfigured: fileApiKeyConfigured,
    enablementDiffersFromEnvFile: typeof envFile.SHOPREPLY_AGENT_ENABLED === 'string' && enabled !== fileEnabled,
    keyConfigurationDiffersFromEnvFile: typeof envFile.SHOPREPLY_AGENT_GEMINI_API_KEY === 'string' && Boolean(apiKey) !== fileApiKeyConfigured,
    modelName: typeof env.SHOPREPLY_AGENT_MODEL === 'string' && env.SHOPREPLY_AGENT_MODEL.trim() ? env.SHOPREPLY_AGENT_MODEL.trim() : 'gemini-3.5-flash-lite',
    timeoutMs: Math.min(Math.max(configuredTimeout, 500), 5000),
  }
}

export function ownerAgentRequestDisposition(body, config) {
  if (body?.agentMode !== true) return 'standard_preview'
  if (!config.enabled) return 'disabled'
  if (!config.apiKeyConfigured) return 'missing_api_key'
  return 'configured'
}

function reportOwnerAgentDiagnostic(res, requestId, outcome, config, trace) {
  if (process.env.NODE_ENV === 'production') return
  res.setHeader('X-ShopReply-Agent-Outcome', outcome)
  console.info(`[shopreply.agent_preview] ${JSON.stringify({
    requestId,
    outcome,
    enabled: config.enabled,
    apiKeyConfigured: config.apiKeyConfigured,
    durationMs: Date.now() - trace.start,
    path: trace.path,
    attempts: trace.attempts || 0,
    providerStatus: trace.providerStatus,
    timeout: Boolean(trace.timeout),
    failureStage: outcome === 'agent_failure' ? trace.stage : undefined,
    fallbackReason: outcome === 'agent_failure'
      ? trace.timeout ? 'timeout' : trace.stage === 'validation' ? 'invalid_output'
        : trace.stage.endsWith('_tool') ? 'tool_error' : 'provider_error'
      : outcome !== 'used' ? outcome : undefined,
    envFileEnabled: config.envFileEnabled,
    envFileApiKeyConfigured: config.envFileApiKeyConfigured,
    enablementDiffersFromEnvFile: config.enablementDiffersFromEnvFile,
    keyConfigurationDiffersFromEnvFile: config.keyConfigurationDiffersFromEnvFile,
  })}`)
}

async function getOrCreateOwnerShop(ownerId) {
  let shop = await Shop.findOne({ ownerId })
  if (shop) return shop
  try {
    return await Shop.create({ key: `owner-${ownerId.toString()}`, ownerId, ...defaultShop })
  } catch (error) {
    if (error?.code === 11000) {
      shop = await Shop.findOne({ ownerId })
      if (shop) return shop
    }
    throw error
  }
}

async function getOwnerWidgetShop(ownerId) {
  const existing = await getOrCreateOwnerShop(ownerId)
  if (existing.publicWidgetId) return existing
  const publicWidgetId = randomBytes(16).toString('hex')
  try {
    const updated = await Shop.findOneAndUpdate(
      { _id: existing._id, ownerId, publicWidgetId: { $exists: false } },
      { $set: { publicWidgetId, widgetEnabled: false, publishedFaqKeys: [] } },
      { returnDocument: 'after' },
    )
    if (updated) return updated
  } catch (error) {
    if (error?.code !== 11000) throw error
  }
  return Shop.findOne({ _id: existing._id, ownerId })
}

function serializeOwnerWidget(shop) {
  const publishedKeys = new Set(shop.publishedFaqKeys || [])
  const selectedFaqIndexes = shop.faqs
    .map((faq, index) => publishedKeys.has(faqPublicationKey(faq, index)) ? index : -1)
    .filter((index) => index >= 0)
  return {
    publicWidgetId: shop.publicWidgetId,
    replyEmailSetup: emailConfiguration(process.env, app.locals.mailTransport),
    enabled: Boolean(shop.widgetEnabled),
    widgetAgentEnabled: Boolean(shop.widgetAgentEnabled),
    agentAvailable: publicAgentAvailable(readOwnerAgentConfiguration()),
    callbackRequestsEnabled: Boolean(shop.callbackRequestsEnabled),
    appointmentRequestsEnabled: Boolean(shop.appointmentRequestsEnabled),
    availabilityEnabled: Boolean(shop.availabilityEnabled),
    availabilityStaffName: shop.availabilityStaffName || '',
    availabilityServiceName: shop.availabilityServiceName || '',
    weeklyWorkingHours: shop.weeklyWorkingHours || [],
    timezone: shop.timezone || '',
    selectedFaqIndexes,
  }
}

function visitorAccess(hash) {
  return { $or: [{ tokenHash: hash }, { continuationHash: hash, verifiedAt: { $exists: true } }] }
}

function serializeConversation(conversation, owner = false) {
  return {
    id: conversation._id.toString(),
    messages: conversation.messages.map((message) => ({
      id: message._id.toString(),
      ...(owner && message.emailStatus ? deliveryView(message) : {}),
      sender: message.sender,
      text: message.text,
      createdAt: message.createdAt,
    })),
  }
}

function serializeShop(shop) {
  return { id: shop.id, shopName: shop.shopName, faqs: shop.faqs.map(({ question, answer }) => ({ question, answer })) }
}

function setSessionOwner(req, user, remember = false, method) {
  return new Promise((resolveSession, rejectSession) => {
    req.session.regenerate((error) => {
      if (error) return rejectSession(error)
      const now = Date.now()
      const duration = remember ? 30 * 86400000 : 12 * 3600000
      req.session.cookie.maxAge = remember ? duration : null
      req.session.remember = remember
      req.session.authenticatedAt = now
      req.session.authMethod = method
      req.session.expiresAt = now + duration
      req.session.version = user.sessionVersion
      req.session.ownerId = user.id
      req.session.email = user.email
      req.session.save((saveError) => saveError ? rejectSession(saveError) : resolveSession())
    })
  })
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Please wait 15 minutes and try again.' },
})

const chatPreviewLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => `owner:${req.session.ownerId}`,
  message: { error: 'You have reached the preview limit. Please wait a minute and try again.' },
})

const ownerAgentLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 6,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => `owner:${req.session.ownerId}`,
  message: { error: 'Agent preview is rate limited. Please wait a minute and try again.' },
})

function optionalOwnerAgentLimiter(req, res, next) {
  if (req.body?.agentMode !== true) return next()
  return ownerAgentLimiter(req, res, next)
}

const publicWidgetLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 40,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'This chat is receiving too many messages. Please try again shortly.' },
})

const callbackRequestLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many callback requests. Please try again shortly.' },
})

const resendVerificationLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many verification attempts. Please wait a minute.' },
})

const publicConversationLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many conversation requests. Please try again shortly.' },
})

const ownerConversationLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => `owner:${req.session.ownerId}`,
  message: { error: 'Too many conversation requests. Please wait a minute and try again.' },
})

const conversationSummaryLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 6,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => `owner:${req.session.ownerId}`,
  message: { error: 'Too many summary requests. Please wait a minute and try again.' },
})

const appointmentRequestLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many appointment requests. Please try again shortly.' },
})

const appointmentStatusLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many status checks. Please try again in a minute.' },
})

const assistedAppointmentLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => `owner:${req.session.ownerId}`,
  message: { error: 'Too many appointment requests. Please try again shortly.' },
})

app.get('/api/health', (req, res) => {
  const connected = storesReady && mongoose.connection.readyState === 1
  res.json({ status: 'ok', database: connected ? 'connected' : 'not connected', ...(!connected && { message: databaseUnavailableMessage() }) })
})

app.use('/api/auth', (req,res,next) => {
  res.set('Cache-Control','no-store')
  next()
})

app.get('/api/auth/csrf', (req, res) => {
  // Tabs share a cookie. Fetching a token in one must not invalidate another.
  res.set('Cache-Control', 'no-store')
  const current = validCsrfCookie(req)
  if (current) return res.json({ csrfToken: current })
  const random = randomBytes(32).toString('base64url')
  const signature = createHmac('sha256', sessionSecret).update(random).digest('base64url')
  const csrfToken = `${random}.${signature}`
  res.cookie(csrfCookieName, csrfToken, {
    httpOnly: false,
    sameSite: 'lax',
    secure: secureCookie,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  })
  res.json({ csrfToken })
})

app.get('/api/auth/me', async (req, res, next) => {
  try {
    const user = await sessionUser(req)
    res.json({ user: user ? { email: user.email } : null })
  } catch (error) { next(error) }
})

async function endSession(req,res) {
  await new Promise((resolve, reject) => req.session.destroy(error => error ? reject(error) : resolve()))
  res.clearCookie(cookieName, { httpOnly: true, sameSite: 'lax', secure: secureCookie })
  res.clearCookie(csrfCookieName, { httpOnly: false, sameSite: 'lax', secure: secureCookie, path: '/' })
}

installOwnerAuth(app, { requireOwner, requireCsrf, requireDatabase, loginLimiter, setSessionOwner, endSession })

app.post('/api/auth/logout', requireCsrf, requireOwner, async (req, res, next) => {
  try {
    await endSession(req,res)
    res.json({ ok:true })
  } catch (error) { next(error) }
})

app.get('/api/shop/warnings', requireOwner, requireDatabase, async (req, res) => {
  try {
    const shop = await Shop.findOne({ ownerId: req.session.ownerId })
      .select('faqs publishedFaqKeys knowledgeSources availabilityEnabled weeklyWorkingHours').lean()
    if (!shop) return res.json({ warnings: [] })
    const items = await CatalogueItem.find({ shopId: shop._id, published: true }).select('name pricePaise').lean()
    res.set('Cache-Control', 'no-store').json({ warnings: shopWarnings(shop, publishedKnowledge(shop), items) })
  } catch {
    res.status(503).json({ error: 'Could not check published shop information.' })
  }
})

app.get('/api/shop', requireOwner, requireDatabase, async (req, res) => {
  try {
    const shop = await getOrCreateOwnerShop(req.session.ownerId)
    res.set(versionHeader, shopVersion(shop)).set('X-ShopReply-FAQ-Limit', String(faqLimit()))
    res.json({ shop: serializeShop(shop) })
  } catch (error) {
    console.error('Could not load owner shop.')
    res.status(503).json({ error: 'Could not load shop data from MongoDB. Check the database connection and try again.' })
  }
})

app.put('/api/shop', requireOwner, requireCsrf, requireDatabase, shopJson, async (req, res) => {
  const validation = validateShopInput(req.body)
  if (validation.error) return res.status(400).json({ error: validation.error })
  try {
    const current = await getOrCreateOwnerShop(req.session.ownerId)
    if (req.get(versionHeader) && req.get(versionHeader) !== shopVersion(current)) return staleShop(res)
    const publishedFaqKeys = remapPublications(current, validation.value.faqs, validation.origins)
    const shop = await Shop.findOneAndUpdate(shopSnapshot(current),
      { $set: { ...validation.value, publishedFaqKeys } }, { returnDocument: 'after', runValidators: true })
    if (!shop) return staleShop(res)
    res.set(versionHeader, shopVersion(shop))
    res.json({ shop: serializeShop(shop) })
  } catch (error) {
    console.error('Could not save owner shop.')
    res.status(503).json({ error: 'Could not save shop data to MongoDB. Check the database connection and try again.' })
  }
})

function serializeCatalogueItem({ _id, name, type, description, pricePaise, published, customerVisible = false }) {
  return { id: _id.toString(), name, type, description, pricePaise, published, customerVisible }
}

app.get('/api/catalogue', requireOwner, requireDatabase, async (req, res) => {
  try {
    const shop = await getOrCreateOwnerShop(req.session.ownerId)
    const items = await CatalogueItem.find({ shopId: shop._id }).sort({ name: 1, _id: 1 }).lean()
    return res.json({ items: items.map(serializeCatalogueItem) })
  } catch {
    return res.status(503).json({ error: 'Could not load the catalogue. Please try again.' })
  }
})

app.post('/api/catalogue', requireOwner, requireCsrf, requireDatabase, async (req, res) => {
  const { customerVisible = false, ...input } = req.body || {}
  if (typeof customerVisible !== 'boolean') return res.status(400).json({ error: 'Choose a valid visibility.' })
  const item = CatalogueItemInput.safeParse(input)
  if (!item.success) return res.status(400).json({ error: 'Enter a name, type, description, and valid INR price with up to two decimal places.' })
  try {
    const shop = await getOrCreateOwnerShop(req.session.ownerId)
    const created = await CatalogueItem.create({ ...item.data, shopId: shop._id, published: customerVisible, customerVisible })
    return res.status(201).json({ item: serializeCatalogueItem(created) })
  } catch {
    return res.status(503).json({ error: 'Could not add the catalogue item. Please try again.' })
  }
})

async function updateCatalogueItem(req, res, changes) {
  try {
    const shop = await getOrCreateOwnerShop(req.session.ownerId)
    const item = await CatalogueItem.findOneAndUpdate(
      { _id: req.params.itemId, shopId: shop._id }, { $set: changes }, { returnDocument: 'after', runValidators: true },
    )
    if (!item) return res.status(404).json({ error: 'Catalogue item not found.' })
    return res.json({ item: serializeCatalogueItem(item) })
  } catch {
    return res.status(503).json({ error: 'Could not update the catalogue item. Please try again.' })
  }
}

app.delete('/api/catalogue/:itemId', requireOwner, requireCsrf, requireDatabase, async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.itemId)) return res.status(404).json({ error: 'Catalogue item not found.' })
  try {
    const shop = await getOrCreateOwnerShop(req.session.ownerId)
    const result = await CatalogueItem.deleteOne({ _id: req.params.itemId, shopId: shop._id })
    if (!result.deletedCount) return res.status(404).json({ error: 'Catalogue item not found.' })
    return res.status(204).end()
  } catch {
    return res.status(503).json({ error: 'Could not delete the catalogue item. Please try again.' })
  }
})

app.patch('/api/catalogue/:itemId', requireOwner, requireCsrf, requireDatabase, (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.itemId)) return res.status(404).json({ error: 'Catalogue item not found.' })
  const item = CatalogueItemInput.safeParse(req.body)
  if (!item.success) return res.status(400).json({ error: 'Enter a name, type, description, and valid INR price with up to two decimal places.' })
  return updateCatalogueItem(req, res, item.data)
})

app.patch('/api/catalogue/:itemId/publication', requireOwner, requireCsrf, requireDatabase, (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.itemId)) return res.status(404).json({ error: 'Catalogue item not found.' })
  const { published, customerVisible = false } = req.body || {}
  if (typeof published !== 'boolean' || typeof customerVisible !== 'boolean' || (customerVisible && !published)) {
    return res.status(400).json({ error: 'Choose a valid visibility.' })
  }
  return updateCatalogueItem(req, res, { published, customerVisible })
})

function serializeKnowledgeGap({ _id, question, count, lastSeenAt, status }) {
  return { id: _id.toString(), question, count, lastSeenAt, status }
}

app.get('/api/knowledge-gaps', requireOwner, requireDatabase, async (req, res) => {
  try {
    const shop = await getOrCreateOwnerShop(req.session.ownerId)
    const gaps = await KnowledgeGap.find({ shopId: shop._id }).sort({ lastSeenAt: -1, _id: -1 }).lean()
    return res.json({ gaps: gaps.map(serializeKnowledgeGap) })
  } catch {
    return res.status(503).json({ error: 'Could not load knowledge gaps. Please try again.' })
  }
})

app.post('/api/knowledge-gaps', requireOwner, requireCsrf, requireDatabase, async (req, res) => {
  const input = KnowledgeGapInput.safeParse(req.body)
  if (!input.success) return res.status(400).json({ error: 'Enter a question and confirm that you removed private details.' })
  const reviewed = reviewGapQuestion(input.data.question)
  if (reviewed.error) return res.status(400).json({ error: reviewed.error })
  try {
    const shop = await getOrCreateOwnerShop(req.session.ownerId)
    if (!validKnowledgeGapOffer(input.data.offer, shop._id, req.sessionID, sessionSecret)) {
      return res.status(403).json({ error: 'This review has expired or belongs to another session. Ask the question again in preview.' })
    }
    const gap = await recordKnowledgeGap(shop._id, reviewed)
    return res.json({ gap: serializeKnowledgeGap(gap) })
  } catch {
    return res.status(503).json({ error: 'Could not save the knowledge gap. Please try again.' })
  }
})

app.patch('/api/knowledge-gaps/:gapId/resolve', requireOwner, requireCsrf, requireDatabase, async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.gapId)) return res.status(404).json({ error: 'Knowledge gap not found.' })
  try {
    const shop = await getOrCreateOwnerShop(req.session.ownerId)
    const gap = await KnowledgeGap.findOneAndUpdate(
      { _id: req.params.gapId, shopId: shop._id }, { $set: { status: 'Resolved' } }, { returnDocument: 'after' },
    )
    if (!gap) return res.status(404).json({ error: 'Knowledge gap not found.' })
    return res.json({ gap: serializeKnowledgeGap(gap) })
  } catch {
    return res.status(503).json({ error: 'Could not resolve the knowledge gap. Please try again.' })
  }
})

app.get('/api/widget', requireOwner, requireDatabase, async (req, res) => {
  try {
    const shop = await getOwnerWidgetShop(req.session.ownerId)
    res.set(versionHeader, shopVersion(shop))
    res.json({ widget: serializeOwnerWidget(shop) })
  } catch (error) {
    console.error('Could not load owner widget settings.')
    res.status(503).json({ error: 'Could not load widget settings. Please try again.' })
  }
})

app.put('/api/widget', requireOwner, requireCsrf, requireDatabase, async (req, res) => {
  const { enabled, faqIndexes, callbackRequestsEnabled, appointmentRequestsEnabled, timezone, availabilityEnabled, availabilityStaffName, availabilityServiceName, weeklyWorkingHours } = req.body || {}
  const { widgetAgentEnabled } = req.body || {}
  if (widgetAgentEnabled !== undefined && typeof widgetAgentEnabled !== 'boolean') return res.status(400).json({ error: 'Choose whether to enable intelligent chat.' })
  if (typeof enabled !== 'boolean') return res.status(400).json({ error: 'Choose whether the widget is enabled.' })
  if (callbackRequestsEnabled !== undefined && typeof callbackRequestsEnabled !== 'boolean') return res.status(400).json({ error: 'Choose whether callback requests are enabled.' })
  if (appointmentRequestsEnabled !== undefined && typeof appointmentRequestsEnabled !== 'boolean') return res.status(400).json({ error: 'Choose whether appointment requests are enabled.' })
  if (availabilityEnabled !== undefined && typeof availabilityEnabled !== 'boolean') return res.status(400).json({ error: 'Choose whether appointment availability is enabled.' })
  if (availabilityStaffName !== undefined && (typeof availabilityStaffName !== 'string' || availabilityStaffName.trim().length > 100)) return res.status(400).json({ error: 'Enter a staff name up to 100 characters.' })
  if (availabilityServiceName !== undefined && (typeof availabilityServiceName !== 'string' || availabilityServiceName.trim().length > 120)) return res.status(400).json({ error: 'Enter a service name up to 120 characters.' })
  if (timezone !== undefined && (typeof timezone !== 'string' || timezone.length > 100 || (timezone.trim() && !isValidTimeZone(timezone.trim())))) return res.status(400).json({ error: 'Enter a valid IANA timezone, such as Asia/Kolkata.' })
  if (!Array.isArray(faqIndexes)
    || faqIndexes.some((index) => !Number.isSafeInteger(index) || index < 0)
    || new Set(faqIndexes).size !== faqIndexes.length) {
    return res.status(400).json({ error: 'Choose valid saved FAQs without duplicates.' })
  }
  if (enabled && faqIndexes.length === 0) return res.status(400).json({ error: 'Select at least one FAQ before enabling the widget.' })

  try {
    const ownerShop = await getOwnerWidgetShop(req.session.ownerId)
    if (req.get(versionHeader) && req.get(versionHeader) !== shopVersion(ownerShop)) return staleShop(res)
    const validatedHours = weeklyWorkingHours === undefined ? { value: ownerShop.weeklyWorkingHours || [] } : validateWeeklyHours(weeklyWorkingHours)
    if (validatedHours.error) return res.status(400).json({ error: validatedHours.error })
    if (faqIndexes.some((index) => !ownerShop.faqs[index]?.question || !ownerShop.faqs[index]?.answer)) {
      return res.status(400).json({ error: 'Only complete saved FAQs can be published.' })
    }
    const publishedFaqKeys = faqIndexes.map((index) => faqPublicationKey(ownerShop.faqs[index], index))
    const nextCallbackSetting = callbackRequestsEnabled ?? Boolean(ownerShop.callbackRequestsEnabled)
    const nextAppointmentSetting = appointmentRequestsEnabled ?? Boolean(ownerShop.appointmentRequestsEnabled)
    const nextTimezone = timezone === undefined ? (ownerShop.timezone || '') : timezone.trim()
    const nextAvailability = availabilityEnabled ?? Boolean(ownerShop.availabilityEnabled)
    const nextStaffName = availabilityStaffName === undefined ? (ownerShop.availabilityStaffName || '') : availabilityStaffName.trim()
    const nextServiceName = availabilityServiceName === undefined ? (ownerShop.availabilityServiceName || '') : availabilityServiceName.trim()
    if (nextAppointmentSetting && !isValidTimeZone(nextTimezone)) return res.status(400).json({ error: 'Choose a valid shop timezone before enabling appointment requests.' })
    if (nextAvailability && (!nextAppointmentSetting || !nextStaffName || !nextServiceName || !isValidTimeZone(nextTimezone) || !validatedHours.value.some((row) => row.enabled))) return res.status(400).json({ error: 'Enable appointment requests and set a service, staff member, timezone, and at least one working day before enabling availability.' })
    const shop = await Shop.findOneAndUpdate(
      shopSnapshot(ownerShop),
      { $set: { widgetEnabled: enabled, ...(widgetAgentEnabled !== undefined && { widgetAgentEnabled }), publishedFaqKeys, callbackRequestsEnabled: nextCallbackSetting, appointmentRequestsEnabled: nextAppointmentSetting, timezone: nextTimezone, availabilityEnabled: nextAvailability, availabilityStaffName: nextStaffName, availabilityServiceName: nextServiceName, weeklyWorkingHours: validatedHours.value } },
      { returnDocument: 'after', runValidators: true },
    )
    if (!shop) return staleShop(res)
    res.set(versionHeader, shopVersion(shop))
    res.json({ widget: serializeOwnerWidget(shop) })
  } catch (error) {
    console.error('Could not save owner widget settings.')
    res.status(503).json({ error: 'Could not save widget settings. Please try again.' })
  }
})

app.get('/api/insights/chat', requireOwner, requireDatabase, async (req, res) => {
  res.set('Cache-Control', 'no-store')
  try {
    const shop = await Shop.findOne({ownerId:req.session.ownerId})
      .select('knowledgeSources.published knowledgeSources.indexState knowledgeSources.indexedPassages').lean()
    res.json({ index:indexSummary(shop || {}), ...await readChatUsage(shop?._id) })
  } catch {
    res.status(503).json({error:'Could not load chat activity.'})
  }
})

app.get('/api/insights', requireOwner, requireDatabase, async (req, res) => {
  res.set('Cache-Control', 'no-store')
  try {
    // Project only the fields needed for totals. Legacy leads predate the type field.
    const shop = await Shop.findOne({ ownerId: req.session.ownerId })
      .select('leads.type appointmentRequests.status').lean()
    const appointments = shop?.appointmentRequests || []
    const openGaps = shop ? await KnowledgeGap.find({ shopId: shop._id, status: 'Open' })
      .sort({ count: -1, lastSeenAt: -1, _id: 1 }).limit(5).select('question count -_id').lean() : []
    res.json({
      callbacks: (shop?.leads || []).filter(lead => !lead.type || lead.type === 'callback').length,
      pending: appointments.filter(item => item.status === 'Pending').length,
      confirmed: appointments.filter(item => item.status === 'Confirmed').length,
      openGaps,
    })
  } catch {
    res.status(503).json({ error: 'Could not load insights. Please try again.' })
  }
})

app.get('/api/leads', requireOwner, requireDatabase, async (req, res) => {
  try {
    const ownerShop = await getOrCreateOwnerShop(req.session.ownerId)
    const shop = await Shop.findOne({ _id: ownerShop._id, ownerId: req.session.ownerId }).select('leads conversations')
    const leads = (shop?.leads || []).map((lead) => ({
      id: lead._id.toString(), name: lead.name, phone: lead.phone,
      message: lead.message, status: lead.status, createdAt: lead.createdAt,
      statusUpdatedAt: lead.statusUpdatedAt,
      type: lead.type,
      ...(lead.type === 'human_handoff' ? {
        question: lead.question,
        conversationId: shop.conversations.find((conversation) => conversation.leadId.equals(lead._id))?._id.toString(),
      } : {}),
    })).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    res.json({ leads })
  } catch (error) {
    console.error('Could not load owner callback requests.')
    res.status(503).json({ error: 'Could not load callback requests. Please try again.' })
  }
})

app.post('/api/chat/preview/handoff-requests', requireOwner, requireCsrf, ownerConversationLimiter, requireDatabase, (req, res) => {
  return submitContactRequest(req, res, { ownerId: req.session.ownerId }, { privatePreview: true })
})

app.get('/api/conversations/:conversationId', requireOwner, ownerConversationLimiter, requireDatabase, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.conversationId)) return res.status(404).json({ error: 'Conversation not found.' })
  try {
    const ownerShop = await getOrCreateOwnerShop(req.session.ownerId)
    const shop = await Shop.findOne({
      _id: ownerShop._id,
      ownerId: req.session.ownerId,
      'conversations._id': req.params.conversationId,
    }).select('conversations')
    const conversation = shop?.conversations.find((item) => item._id.toString() === req.params.conversationId)
    if (!conversation) return res.status(404).json({ error: 'Conversation not found in your shop.' })
    res.json({ conversation: serializeConversation(conversation, true) })
  } catch {
    console.error('Could not load owner conversation.')
    res.status(503).json({ error: 'Could not load the conversation. Please try again.' })
  }
})

app.get('/api/conversations/:conversationId/summary-excerpt', requireOwner, ownerConversationLimiter, requireDatabase, async (req, res) => {
  const { conversationId } = req.params
  if (!mongoose.isObjectIdOrHexString(conversationId)) return res.status(404).json({ error: 'Conversation not found.' })
  res.set('Cache-Control', 'no-store')
  try {
    const excerpt = await loadSummaryExcerpt(req.session.ownerId, new mongoose.Types.ObjectId(conversationId))
    if (!excerpt) return res.status(404).json({ error: 'Conversation not found in your shop.' })
    return res.json({ excerpt })
  } catch {
    return res.status(503).json({ error: 'Could not prepare the conversation excerpt. Please try again.' })
  }
})

app.post('/api/conversations/:conversationId/summary', requireOwner, requireCsrf, conversationSummaryLimiter, requireDatabase, async (req, res) => {
  const { conversationId } = req.params
  if (!mongoose.isObjectIdOrHexString(conversationId)) return res.status(404).json({ error: 'Conversation not found.' })
  res.set('Cache-Control', 'no-store')
  const input = ConversationSummaryInput.safeParse(req.body)
  if (!input.success) return res.status(400).json({ error: 'Review and approve one to four short excerpts before requesting a summary.' })

  try {
    const excerpt = await loadSummaryExcerpt(req.session.ownerId, new mongoose.Types.ObjectId(conversationId))
    if (!excerpt) return res.status(404).json({ error: 'Conversation not found in your shop.' })
    const messages = approvedSummaryMessages(excerpt, input.data.messages)
    if (!messages) return res.status(400).json({ error: 'Use [redacted] to replace private details or clear a message to omit it. Reopen the review if the conversation changed.' })

    const { apiKey, modelName, timeoutMs } = readOwnerAgentConfiguration()
    if (!apiKey) return res.status(503).json({ error: 'Conversation summaries require the server’s Gemini agent key.' })
    const model = new ChatGoogleGenerativeAI({ apiKey, model: modelName, temperature: 0, maxOutputTokens: 256, maxRetries: 0 })
    const summary = await summarizeReviewedExcerpt(model, messages, timeoutMs)
    return res.json({ summary })
  } catch {
    return res.status(503).json({ error: 'Could not generate a verified summary. Please try again.' })
  }
})

app.post('/api/conversations/:conversationId/messages/:messageId/retry-email', requireOwner, requireCsrf, ownerConversationLimiter, requireDatabase, async (req, res) => {
  const { conversationId, messageId } = req.params
  if (![conversationId, messageId].every(id => mongoose.isObjectIdOrHexString(id))) return res.sendStatus(404)
  try {
    const shop = await Shop.findOne({ ownerId: req.session.ownerId, 'conversations._id': conversationId })
    const conversation = shop?.conversations.id(conversationId)
    const message = conversation?.messages.id(messageId)
    if (!message || message.sender !== 'owner') return res.sendStatus(404)
    if (deliveryView(message).canRetryEmail) await deliver(shop, conversation, message, app.locals.mailTransport)
    res.json({ conversation: serializeConversation(conversation, true) })
  } catch { res.status(503).json({ error: 'Could not retry email. Refresh to check delivery.' }) }
})

app.post('/api/conversations/:conversationId/messages', requireOwner, requireCsrf, ownerConversationLimiter, requireDatabase, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.conversationId)) return res.status(404).json({ error: 'Conversation not found.' })
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : ''
  const idempotencyKey = req.get('Idempotency-Key') || ''
  if (!text || text.length > 2000) return res.status(400).json({ error: 'Enter a message up to 2,000 characters.' })
  if (!/^[a-f0-9-]{16,80}$/i.test(idempotencyKey)) return res.status(400).json({ error: 'The message could not be verified. Please try again.' })
  try {
    const ownerShop = await getOrCreateOwnerShop(req.session.ownerId)
    const conversationId = new mongoose.Types.ObjectId(req.params.conversationId)
    const thread = ownerShop.conversations.id(conversationId)
    if (!thread) return res.status(404).json({ error: 'Conversation not found in your shop.' })
    const verified = !!thread.verifiedAt
    const questionId = req.body.questionId
    let draft
    if (questionId !== undefined) {
      const question = typeof questionId === 'string' && thread.messages.find(item =>
        item.sender === 'visitor' && item._id.toString() === questionId)
      if (!question) return res.status(400).json({ error: 'Choose a visitor question in this conversation.' })
      draft = { _id: new mongoose.Types.ObjectId(), fromReply: true, title: question.text, content: text, published: false }
    }
    const message = { sender: 'owner', text, idempotencyKey, createdAt: new Date(),
      ...(draft ? { sourceId: draft._id } : {}),
      ...(verified ? { emailStatus: 'pending', emailShopName: ownerShop.shopName } : {}) }
    const shop = await Shop.findOneAndUpdate(
      {
        _id: ownerShop._id,
        ownerId: req.session.ownerId,
        conversations: { $elemMatch: { _id: conversationId, messages: { $not: { $elemMatch: { idempotencyKey } } } } },
      },
      // One atomic write and one idempotency key cover both the reply and draft.
      { $push: { 'conversations.$.messages': message, ...(draft ? { knowledgeSources: draft } : {}) } },
      { returnDocument: 'after', runValidators: true, projection: { conversations: 1 } },
    )
    let conversation = shop?.conversations.find((item) => item._id.equals(conversationId))
    if (!conversation) {
      const currentShop = await Shop.findOne({ _id: ownerShop._id, ownerId: req.session.ownerId, 'conversations._id': conversationId }).select('conversations')
      conversation = currentShop?.conversations.find((item) => item._id.equals(conversationId))
      if (!conversation || !conversation.messages.some((item) => item.idempotencyKey === idempotencyKey)) {
        return res.status(404).json({ error: 'Conversation not found in your shop.' })
      }
    }
    const saved = conversation.messages.find(item => item.idempotencyKey === idempotencyKey)
    if (saved.sender !== 'owner' || saved.text !== text || Boolean(saved.sourceId) !== Boolean(draft)) {
      return res.status(409).json({ error: 'This request was already used. Refresh to check your previous reply.' })
    }
    if (shop && verified) {
      try { await deliver(ownerShop, conversation, saved, app.locals.mailTransport) }
      catch { /* Reply already saved. Pending attempts can be recovered independently. */ }
    }
    res.json({ conversation: serializeConversation(conversation, true), ...(saved.sourceId ? { draftId: saved.sourceId } : {}) })
  } catch {
    console.error('Could not save owner conversation message.')
    res.status(503).json({ error: 'Could not send the message. Please try again.' })
  }
})

const ownerAlertLimiter = rateLimit({
  windowMs: 15 * 60_000, limit: 8, standardHeaders: 'draft-8', legacyHeaders: false,
  keyGenerator: req => String(req.session.ownerId),
  message: { error: 'Too many verification attempts. Try again in 15 minutes.' },
})

app.get('/api/notifications/email', requireOwner, requireDatabase, async (req, res) => {
  res.set('Cache-Control', 'no-store')
  try {
    res.json({ state: await alertSettings(req.session) })
  } catch { res.status(503).json({ error: 'Could not load email settings.' }) }
})

app.post('/api/notifications/email/code', requireOwner, requireCsrf, ownerAlertLimiter, requireDatabase, async (req, res) => {
  try {
    const sent = await requestAlertCode(req.session, app.locals.mailTransport)
    if (!sent) return res.status(409).json({ error: 'Refresh the dashboard to check your email settings.' })
    res.json({ state: 'pending' })
  } catch { res.status(503).json({ error: 'Could not send a verification code. Check your email setup and try again.' }) }
})

app.post('/api/notifications/email/verify', requireOwner, requireCsrf, ownerAlertLimiter, requireDatabase, async (req, res) => {
  try {
    if (!await verifyAlertCode(req.session, req.body?.code)) return res.status(400).json({ error: 'Invalid or expired code. Use the latest code.' })
    res.json({ state: 'enabled' })
  } catch { res.status(503).json({ error: 'Could not verify email. Please try again.' }) }
})

app.delete('/api/notifications/email', requireOwner, requireCsrf, requireDatabase, async (req, res) => {
  try {
    await Shop.updateOne({ ownerId: req.session.ownerId }, { $unset: { ownerAlert: 1 } })
    res.json({ state: 'off' })
  } catch { res.status(503).json({ error: 'Could not turn off email alerts.' }) }
})

app.get('/api/notifications', requireOwner, requireDatabase, async (req, res) => {
  res.set('Cache-Control', 'no-store')
  try {
    const shop = await Shop.findOne({ ownerId: req.session.ownerId }).select('ownerNotifications').lean()
    const notifications = (shop?.ownerNotifications || []).map(({ _id, kind, createdAt, readAt }) => ({
      id: _id.toString(), kind, createdAt, read: Boolean(readAt),
    })).reverse()
    res.json({ unreadCount: notifications.filter(item => !item.read).length, notifications })
  } catch {
    res.status(503).json({ error: 'Could not load notifications.' })
  }
})

app.patch('/api/notifications/:id/read', requireOwner, requireCsrf, requireDatabase, async (req, res) => {
  const { id } = req.params
  if (!mongoose.isObjectIdOrHexString(id)) return res.sendStatus(404)
  try {
    const scope = { ownerId: req.session.ownerId, 'ownerNotifications._id': id }
    const result = await Shop.updateOne(scope, {
      $set: { 'ownerNotifications.$[notice].readAt': new Date() },
    }, { arrayFilters: [{ 'notice._id': id, 'notice.readAt': null }], timestamps: false })
    if (!result.matchedCount) return res.sendStatus(404)
    res.sendStatus(204)
  } catch {
    res.status(503).json({ error: 'Could not mark notification as read.' })
  }
})

app.get('/api/appointment-requests', requireOwner, requireDatabase, async (req, res) => {
  try {
    const ownerShop = await getOrCreateOwnerShop(req.session.ownerId)
    const shop = await Shop.findOne({ _id: ownerShop._id, ownerId: req.session.ownerId }).select('appointmentRequests')
    const requests = (shop?.appointmentRequests || []).map((item) => ({
      id: item._id.toString(), service: item.service, preferredAt: item.preferredAt,
      timezone: item.timezone, name: item.name, phone: item.phone,
      status: item.status, createdAt: item.createdAt, statusUpdatedAt: item.statusUpdatedAt,
      availabilityManaged: Boolean(item.availabilityManaged),
      ...notificationView(item),
    })).sort((a, b) => new Date(a.preferredAt) - new Date(b.preferredAt))
    res.json({ requests })
  } catch {
    console.error('Could not load owner appointment requests.')
    res.status(503).json({ error: 'Could not load appointment requests. Please try again.' })
  }
})

app.post('/api/appointment-requests', requireOwner, requireCsrf, assistedAppointmentLimiter, requireDatabase, (req, res) => {
  return submitAppointmentRequest(req, res, {
    ownerId: req.session.ownerId, appointmentRequestsEnabled: true, availabilityEnabled: true,
  }, { assisted: true })
})

app.post('/api/appointment-requests/:requestId/retry-email', requireOwner, requireCsrf, assistedAppointmentLimiter, requireDatabase, async (req, res) => {
  const { requestId } = req.params
  if (!mongoose.isObjectIdOrHexString(requestId)) return res.sendStatus(404)
  try {
    const shop = await Shop.findOne({ ownerId: req.session.ownerId, 'appointmentRequests._id': requestId })
      .select('shopName publicWidgetId appointmentRequests')
    const item = shop?.appointmentRequests.id(requestId)
    if (!item) return res.sendStatus(404)
    if (notificationView(item).canRetryEmail) await notifyDecision(shop, item, app.locals.mailTransport)
    res.json({ request: notificationView(item) })
  } catch { res.status(503).json({ error: 'Could not check email delivery. Refresh to see its status.' }) }
})

app.patch('/api/appointment-requests/:requestId/status', requireOwner, requireCsrf, requireDatabase, async (req, res) => {
  const { requestId } = req.params
  const { status } = req.body || {}
  if (!mongoose.isValidObjectId(requestId)) return res.status(400).json({ error: 'Invalid appointment request ID.' })
  if (!['Confirmed', 'Declined'].includes(status)) return res.status(400).json({ error: 'Choose Confirmed or Declined.' })
  try {
    const ownerShop = await getOrCreateOwnerShop(req.session.ownerId)
    const updatedAt = new Date()
    const currentShop = await Shop.findOne({ _id: ownerShop._id, ownerId: req.session.ownerId, appointmentRequests: { $elemMatch: { _id: requestId, status: 'Pending' } } }).select('timezone availabilityEnabled availabilityServiceName weeklyWorkingHours appointmentRequests')
    const currentRequest = currentShop?.appointmentRequests.find((item) => item._id.toString() === requestId && item.status === 'Pending')
    if (!currentRequest) return res.status(409).json({ error: 'This request is no longer pending. Refresh to see its latest status.' })
    const pendingRequest = { _id: requestId, status: 'Pending' }
    const query = { _id: ownerShop._id, ownerId: req.session.ownerId, appointmentRequests: { $elemMatch: pendingRequest } }
    const update = { $set: { 'appointmentRequests.$[target].status': status, 'appointmentRequests.$[target].statusUpdatedAt': updatedAt } }
    if (status === 'Confirmed') {
      pendingRequest.preferredAt = { $gt: updatedAt }
      if (currentRequest.availabilityManaged) {
        if (!currentShop.availabilityEnabled || currentRequest.service !== currentShop.availabilityServiceName || !isValidTimeZone(currentShop.timezone) || currentRequest.timezone !== currentShop.timezone) return res.status(409).json({ error: 'Availability changed. This request no longer matches the shop service or schedule.' })
        const local = slotFitsSchedule(currentRequest.preferredAt, currentShop.timezone, currentShop.weeklyWorkingHours || [])
        if (!local) return res.status(409).json({ error: 'Availability changed. This request no longer fits the shop schedule.' })
        query.timezone = currentShop.timezone
        query.availabilityEnabled = true
        query.availabilityServiceName = currentRequest.service
        query.weeklyWorkingHours = { $elemMatch: { dayOfWeek: local.dayOfWeek, enabled: true, startTime: { $lte: local.time }, endTime: { $gte: local.endTime } } }
        query.reservedSlots = { $not: { $elemMatch: { slotStart: currentRequest.preferredAt } } }
        pendingRequest.availabilityManaged = true
        pendingRequest.preferredAt = { $eq: currentRequest.preferredAt, $gt: updatedAt }
        pendingRequest.timezone = currentRequest.timezone
        update.$push = { reservedSlots: { slotStart: currentRequest.preferredAt, requestId: currentRequest._id, createdAt: updatedAt } }
      }
    }
    const shop = await Shop.findOneAndUpdate(
      query,
      update,
      { returnDocument: 'after', runValidators: true, projection: { appointmentRequests: 1 }, arrayFilters: [{ 'target._id': new mongoose.Types.ObjectId(requestId), 'target.status': 'Pending' }] },
    )
    const item = shop?.appointmentRequests.find((requestItem) => requestItem._id.toString() === requestId)
    if (!item) return res.status(409).json({ error: status === 'Confirmed' && currentRequest.availabilityManaged ? 'This slot is no longer available or the schedule changed. The request remains Pending.' : 'This request is no longer pending or its requested time has passed. Refresh to see its latest status.' })
    // The decision and any reservation have already committed.
    await notifyDecision(ownerShop, item, app.locals.mailTransport).catch(() => {})
    res.json({ request: { id: item._id.toString(), status: item.status, statusUpdatedAt: item.statusUpdatedAt, ...notificationView(item) } })
  } catch {
    console.error('Could not save appointment request decision.')
    res.status(503).json({ error: 'Could not save the appointment decision. Please try again.' })
  }
})

const leadReviewLimiter = rateLimit({
  windowMs: 60_000, limit: 10, keyGenerator: req => req.session.ownerId,
  message: { error: 'Please wait a minute before generating more suggestions.' },
})

async function prepareLeadReview(req, res, next) {
  res.set('Cache-Control', 'no-store')
  const { leadId } = req.params
  if (!mongoose.isObjectIdOrHexString(leadId)) return res.status(404).json({ error: 'Callback not found.' })
  try {
    const excerpt = await loadCallbackExcerpt(req.session.ownerId, new mongoose.Types.ObjectId(leadId))
    if (excerpt === null) return res.status(404).json({ error: 'Callback not found.' })
    res.locals.excerpt = excerpt
    next()
  } catch {
    res.status(503).json({ error: 'Could not load the callback message.' })
  }
}

app.get('/api/leads/:leadId/review', requireOwner, requireDatabase, prepareLeadReview, (req, res) => {
  res.json({ excerpt: res.locals.excerpt })
})

const leadGeneration = [requireOwner, requireCsrf, leadReviewLimiter, requireDatabase, prepareLeadReview]
app.post('/api/leads/:leadId/review', ...leadGeneration, (req, res) => generateLeadText(req, res, false))
app.post('/api/leads/:leadId/follow-up', ...leadGeneration, (req, res) => generateLeadText(req, res, true))

async function generateLeadText(req, res, drafting) {
  const input = LeadReview.safeParse(req.body)
  if (!input.success || !validLeadEdit(res.locals.excerpt, input.data.excerpt)) {
    return res.status(400).json({ error: 'Replace private details with [redacted] and approve the reviewed excerpt.' })
  }
  const { excerpt } = input.data
  const field = drafting ? 'draft' : 'suggestion'
  if (!/\p{L}/u.test(excerpt.replaceAll('[redacted]', ''))) return res.json({ [field]: null })
  const trace = { stage: 'model_setup' }
  const started = Date.now()
  try {
    const { apiKey, modelName } = readOwnerAgentConfiguration()
    if (!apiKey) return res.status(503).json({ error: 'Gemini is not configured for lead review.' })
    const model = new ChatGoogleGenerativeAI({ apiKey, model: modelName, temperature: 0, maxOutputTokens: 384, maxRetries: 0 })
    // An explicit owner review can wait longer than an interactive chat turn.
    const reviewTimeoutMs = 12_000
    const generate = drafting ? draftFollowUp : suggestLead
    res.json({ [field]: await generate(model, excerpt, reviewTimeoutMs, trace) })
  } catch (error) {
    if (process.env.NODE_ENV !== 'production') {
      const status = error?.status ?? error?.response?.status
      console.warn('[shopreply.lead_review]', JSON.stringify({
        stage: trace.stage, elapsedMs: Date.now() - started, timedOut: Boolean(trace.timedOut),
        httpStatus: Number.isInteger(status) && status >= 400 && status <= 599 ? status : undefined,
      }))
    }
    res.status(503).json({ error: drafting ? 'Could not generate a follow-up draft. Please try again.' : 'Could not generate a verified suggestion. Please try again.' })
  }
}

app.patch('/api/leads/:leadId/status', requireOwner, requireCsrf, requireDatabase, async (req, res) => {
  const { leadId } = req.params
  const { status } = req.body || {}
  if (!mongoose.isValidObjectId(leadId)) return res.status(400).json({ error: 'Invalid lead ID.' })
  if (!['Contacted', 'Closed'].includes(status)) return res.status(400).json({ error: 'Choose a valid next lead status.' })
  try {
    const ownerShop = await getOrCreateOwnerShop(req.session.ownerId)
    const previousStatus = status === 'Contacted' ? 'New' : 'Contacted'
    const statusUpdatedAt = new Date()
    const shop = await Shop.findOneAndUpdate(
      { _id: ownerShop._id, ownerId: req.session.ownerId, leads: { $elemMatch: { _id: leadId, status: previousStatus } } },
      { $set: { 'leads.$.status': status, 'leads.$.statusUpdatedAt': statusUpdatedAt } },
      { returnDocument: 'after', runValidators: true, projection: { leads: 1 } },
    )
    const lead = shop?.leads.find((item) => item._id.toString() === leadId)
    if (!lead) return res.status(409).json({ error: 'This lead has changed or cannot move to that status.' })
    res.json({ lead: { id: lead._id.toString(), status: lead.status, statusUpdatedAt: lead.statusUpdatedAt } })
  } catch {
    console.error('Could not update callback request status.')
    res.status(503).json({ error: 'Could not update the lead status. Please try again.' })
  }
})

function serializeKnowledgeSource(source) {
  return { id: source.id || source._id.toString(), title: source.title, content: source.content,
    ...(source.fromReply ? { fromReply: true, publishedQuestion: source.publishedQuestion || '' } : {}),
    published: Boolean(source.published), publishedContent: source.publishedContent || '', createdAt: source.createdAt }
}

app.get('/api/knowledge-sources', requireOwner, requireDatabase, async (req, res) => {
  try {
    const ownerShop = await getOrCreateOwnerShop(req.session.ownerId)
    const shop = await Shop.findOne({ _id: ownerShop._id, ownerId: req.session.ownerId }).select('knowledgeSources')
    res.json({ sources: shop.knowledgeSources.map(serializeKnowledgeSource) })
  } catch (error) {
    console.error('Could not load owner knowledge sources.')
    res.status(503).json({ error: 'Could not load your knowledge sources. Please try again.' })
  }
})

app.post('/api/knowledge-sources', requireOwner, requireCsrf, requireDatabase, draftJson, async (req, res) => {
  const validation = validateKnowledgeSource(req.body)
  if (validation.error) return res.status(400).json({ error: validation.error })
  try {
    const ownerShop = await getOrCreateOwnerShop(req.session.ownerId)
    const shop = await Shop.findOneAndUpdate(
      { _id: ownerShop._id, ownerId: req.session.ownerId },
      { $push: { knowledgeSources: validation.value } },
      { returnDocument: 'after', runValidators: true, projection: { knowledgeSources: 1 } },
    )
    if (!shop) return res.status(404).json({ error: 'Your shop could not be found.' })
    res.status(201).json({ source: serializeKnowledgeSource(shop.knowledgeSources.at(-1)) })
  } catch (error) {
    console.error('Could not save owner knowledge source.')
    res.status(503).json({ error: 'Could not save your knowledge source. Please try again.' })
  }
})

app.post('/api/knowledge-sources/upload-pdf', requireOwner, requireCsrf, requireDatabase, parsePdfRequestBody, async (req, res) => {
  const fileName = pdfUploadName(req.get('X-File-Name'))
  let pdf
  try {
    pdf = await extractPdf(req.body, fileName, req.get('Content-Type'), req.get('X-PDF-OCR') === 'all')
  } catch (error) {
    logPdfUploadDiagnostic(error.stage || 'text_extraction', req, error)
    return sendPdfUploadError(res, error)
  }
  const validation = validateKnowledgeSource({ title: pdfSourceTitle(fileName), content: pdf.text })
  if (validation.error) return res.status(400).json({ error: validation.error })
  try {
    const ownerShop = await getOrCreateOwnerShop(req.session.ownerId)
    const shop = await Shop.findOneAndUpdate(
      { _id: ownerShop._id, ownerId: req.session.ownerId },
      { $push: { knowledgeSources: validation.value } },
      { returnDocument: 'after', runValidators: true, projection: { knowledgeSources: 1 } },
    )
    if (!shop) return res.status(404).json({ error: 'Your shop could not be found.' })
    res.status(201).json({ extraction: pdf.extraction, source: serializeKnowledgeSource(shop.knowledgeSources.at(-1)) })
  } catch (error) {
    console.error('Could not save extracted Knowledge Base PDF text.')
    res.status(503).json({ error: 'Could not save the extracted PDF text. Please try again.' })
  }
})

app.put('/api/knowledge-sources/:sourceId/replace-pdf', requireOwner, requireCsrf, requireDatabase, parsePdfRequestBody, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.sourceId)) return res.status(404).json({ error: 'Knowledge source not found.' })
  let ownerShop
  try {
    ownerShop = await getOrCreateOwnerShop(req.session.ownerId)
    const ownsSource = await Shop.exists({ _id: ownerShop._id, ownerId: req.session.ownerId,
      knowledgeSources: { $elemMatch: { _id: req.params.sourceId, fromReply: { $ne: true } } } })
    if (!ownsSource) return res.status(404).json({ error: 'Knowledge source not found in your shop.' })
  } catch (error) {
    console.error('Could not verify Knowledge Base PDF replacement ownership.')
    return res.status(503).json({ error: 'Could not replace the source right now. Please try again.' })
  }
  const fileName = pdfUploadName(req.get('X-File-Name'))
  let pdf
  try {
    pdf = await extractPdf(req.body, fileName, req.get('Content-Type'), req.get('X-PDF-OCR') === 'all')
  } catch (error) {
    logPdfUploadDiagnostic(error.stage || 'text_extraction', req, error)
    return sendPdfUploadError(res, error)
  }
  try {
    const shop = await Shop.findOneAndUpdate(
      { _id: ownerShop._id, ownerId: req.session.ownerId, 'knowledgeSources._id': req.params.sourceId },
      { $set: { 'knowledgeSources.$.content': pdf.text } },
      { returnDocument: 'after', runValidators: true, projection: { knowledgeSources: 1 } },
    )
    const source = shop?.knowledgeSources.find((item) => item._id.toString() === req.params.sourceId)
    if (!source) return res.status(404).json({ error: 'Knowledge source not found in your shop.' })
    res.json({ extraction: pdf.extraction, source: serializeKnowledgeSource(source) })
  } catch (error) {
    console.error('Could not replace Knowledge Base PDF text.')
    res.status(503).json({ error: 'Could not save the replacement PDF text. Your saved source was not changed.' })
  }
})

app.patch('/api/knowledge-sources/:sourceId', requireOwner, requireCsrf, requireDatabase, draftJson, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.sourceId)) return res.status(404).json({ error: 'Knowledge source not found.' })
  try {
    const ownerShop = await getOrCreateOwnerShop(req.session.ownerId)
    const existing = ownerShop.knowledgeSources.id(req.params.sourceId)
    if (!existing) return res.status(404).json({ error: 'Knowledge source not found in your shop.' })
    const validation = validateKnowledgeSource(req.body, existing.fromReply)
    if (validation.error) return res.status(400).json({ error: validation.error })
    const shop = await Shop.findOneAndUpdate(
      { _id: ownerShop._id, ownerId: req.session.ownerId, 'knowledgeSources._id': req.params.sourceId },
      { $set: { 'knowledgeSources.$.title': validation.value.title, 'knowledgeSources.$.content': validation.value.content } },
      { returnDocument: 'after', runValidators: true, projection: { knowledgeSources: 1 } },
    )
    const source = shop?.knowledgeSources.find((item) => item._id.toString() === req.params.sourceId)
    if (!source) return res.status(404).json({ error: 'Knowledge source not found in your shop.' })
    res.json({ source: serializeKnowledgeSource(source) })
  } catch (error) {
    console.error('Could not update owner knowledge source.')
    res.status(503).json({ error: 'Could not update your knowledge source. Please try again.' })
  }
})

app.patch('/api/knowledge-sources/:sourceId/publication', requireOwner, requireCsrf, requireDatabase, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.sourceId)) return res.status(404).json({ error: 'Knowledge source not found.' })
  if (typeof req.body?.published !== 'boolean') return res.status(400).json({ error: 'Choose whether this source is published.' })
  try {
    const ownerShop = await getOrCreateOwnerShop(req.session.ownerId)
    const currentShop = await Shop.findOne({ _id: ownerShop._id, ownerId: req.session.ownerId, 'knowledgeSources._id': req.params.sourceId }).select('knowledgeSources')
    const currentSource = currentShop?.knowledgeSources.find((item) => item._id.toString() === req.params.sourceId)
    if (!currentSource) return res.status(404).json({ error: 'Knowledge source not found in your shop.' })
    const currentContent = currentSource.content
    const published = req.body.published
    const setValues = { 'knowledgeSources.$.published': published, 'knowledgeSources.$.publishedContent': published ? currentContent : '' }
    setValues['knowledgeSources.$.indexVersion'] = randomBytes(16).toString('hex')
    setValues['knowledgeSources.$.indexState'] = 'queued'
    setValues['knowledgeSources.$.indexedPassages'] = 0
    if (currentSource.fromReply) {
      if (published && (req.body.title !== currentSource.title || req.body.content !== currentContent)) {
        return res.status(409).json({ error: 'Review the latest question and answer before publishing.' })
      }
      setValues['knowledgeSources.$.publishedQuestion'] = published ? currentSource.title : ''
    }
    const shop = await Shop.findOneAndUpdate(
      { _id: ownerShop._id, ownerId: req.session.ownerId, knowledgeSources: { $elemMatch: { _id: req.params.sourceId, title: currentSource.title, content: currentContent } } },
      { $set: setValues },
      { returnDocument: 'after', runValidators: true, projection: { knowledgeSources: 1 } },
    )
    const source = shop?.knowledgeSources.find((item) => item._id.toString() === req.params.sourceId)
    if (!source) return res.status(409).json({ error: 'This source changed while you were publishing it. Refresh and try again.' })
    if (published) scheduleIndexing()
    res.json({ source: serializeKnowledgeSource(source) })
  } catch (error) {
    console.error('Could not change owner knowledge source publication.')
    res.status(503).json({ error: 'Could not update source publication. Please try again.' })
  }
})

app.delete('/api/knowledge-sources/:sourceId', requireOwner, requireCsrf, requireDatabase, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.sourceId)) return res.status(404).json({ error: 'Knowledge source not found.' })
  try {
    const ownerShop = await getOrCreateOwnerShop(req.session.ownerId)
    const shop = await Shop.findOneAndUpdate(
      { _id: ownerShop._id, ownerId: req.session.ownerId, 'knowledgeSources._id': req.params.sourceId },
      { $pull: { knowledgeSources: { _id: req.params.sourceId } } },
      { returnDocument: 'after', projection: { _id: 1 } },
    )
    if (!shop) return res.status(404).json({ error: 'Knowledge source not found in your shop.' })
    res.json({ deleted: true, sourceId: req.params.sourceId })
  } catch (error) {
    console.error('Could not delete owner knowledge source.')
    res.status(503).json({ error: 'Could not delete your knowledge source. Please try again.' })
  }
})

function publishedKnowledge(shop) {
  const keys = new Set(shop.publishedFaqKeys || [])
  const faqs = (shop.faqs || []).filter((faq, index) => keys.has(faqPublicationKey(faq, index)))
  const sources = []
  for (const source of shop.knowledgeSources || []) {
    if (!source.published || !source.publishedContent?.trim()) continue
    if (source.fromReply) {
      // Use both approved snapshots. The edited question may still be private.
      if (source.publishedQuestion) faqs.push({ question: source.publishedQuestion, answer: source.publishedContent, fromReply: true })
    } else {
      sources.push({ published: true, publishedContent: source.publishedContent })
    }
  }
  return { faqs, sources }
}

export function readPublishedShopKnowledge(shop, query) {
  const { faqs, sources } = publishedKnowledge(shop)
  const sourceAnswer = publishedTextAnswer(query, faqs, sources)
  return sourceAnswer ? { found: true, answer: sourceAnswer } : { found: false, answer: null }
}

function exactFaq(faqs, question) {
  const key = value => value.trim().replace(/\s+/g, ' ').toLowerCase()
  const matches = faqs.filter(faq => key(faq.question) === key(question))
  return matches.length === 1 ? matches[0].answer : undefined
}

function withAppointmentOffer(shop, result) {
  if (!result.appointmentSlot) return result
  const { serviceName, slotStart, timezone } = result.appointmentSlot
  delete result.appointmentSlot
  if (shop.appointmentRequestsEnabled && shop.availabilityEnabled) {
    const { date, time } = getSlotLocalInfo(new Date(slotStart), timezone)
    result.appointmentOffer = { service: serviceName, slotStart, timezone, date, time }
  }
  return result
}

function publicAgentAvailable(config) {
  return config.enabled && config.apiKeyConfigured && process.env.SHOPREPLY_PUBLIC_AGENT_ENABLED !== 'false'
}

function containsPrivateDetails(text) {
  return /[^\s@]+@[^\s@]+|(?:\+?\d[ ().-]*){9,}|\b(?:order|tracking|reference)\s*(?:number|id|no\.?|#)\s*[\w-]+/i.test(text)
}

// Build both AI surfaces from the same published snapshot and server-owned visibility.
function sharedChat(shop, config, { faqs, sources, trace, surface }) {
  const customerOnly = surface === 'widget'
  const usage = chatUsage(shop._id, surface, trace, config.modelName)
  const publishedItems = { shopId: shop._id, published: true, ...(customerOnly && { customerVisible: true }) }
  // Share one bounded read only within this request, including multi-part quotes.
  let catalogueRead
  const getItems = () => catalogueRead ??= CatalogueItem.find(publishedItems).select('name type pricePaise description -_id')
    .sort({ name: 1, _id: 1 }).limit(100).lean().exec()
  const calculate = (question, memory) => businessTurn({ question:rewriteQuestion(question), memory, faqs, sources, getItems })
  const describeShop = async () => introduction(shop, await CatalogueItem.exists(publishedItems),
    !customerOnly || shop.callbackRequestsEnabled)
  const agent = async (original, read, complex) => {
    const { question, language } = mixedQuestion(original)
    const localQuery = language ? question : rewriteQuestion(question)
    trace.rewritten = question !== localQuery
    // A qualified benefit cannot pass the evidence validator if a required
    // condition occurs nowhere in the published material. Avoid a model call.
    const required = benefitConditions(localQuery)
    if (!complex && !language && required.length >= 2 && /^(?:do you|is|are|does)\b/i.test(localQuery)) {
      const texts = [...faqs.map(f=>f.answer), ...sources.filter(s=>s.published).map(s=>s.publishedContent)]
      if (!texts.some(text=>required.every(pattern=>pattern.test(text)))) {
        const items = await getItems()
        if (!items.some(item=>required.every(pattern=>pattern.test(item.name+' '+item.description)))) {
          trace.retrieval='unsupported_conditions'
          return {answer:noKnowledgeAnswer, unanswered:true, knowledgeGapOffered:true}
        }
      }
    }
    const first = await read(localQuery)
    const simple = !complex && !language && !/\b(?:book|appointment|slot|tomorrow|translate|reply|language)\b/i.test(original)
    if (simple && first && !priceSubject(localQuery) && policyConflict(first,sources,faqs)) {
      trace.conflict=true
      return {answer:noKnowledgeAnswer,unanswered:true}
    }
    if (first && !language && trace.retrieval === 'fact' && priceSubject(localQuery)) {
      return { answer: first, replyLanguage: 'en' }
    }
    if (first && simple && ['direct', 'faq', 'fact', 'passage'].includes(trace.retrieval)) {
      return { answer: first, replyLanguage: 'en' }
    }
    if (complex && !language && !trace.conflict) {
      const combined = combinedFacts(localQuery, faqs, sources)
      if (combined) {
        trace.retrieval = 'combined'
        return { answer: combined, replyLanguage: 'en' }
      }
    }
    const search = async query => {
      if (first || trace.conflict || trace.incomplete || query === localQuery) return first
      return read(query)
    }
    const reviewMatch = complex || (!language && (!first || trace.retrieval === 'vector'))
    let localPolicy, reviewed=false
    const getEvidence = async (rewrites, match, deadline) => {
      trace.directPolicy=false
      trace.compactPolicy=false
      const candidates = []
      let semanticRanking
      const lexical = collectEvidence({
        candidates,
        faqs, sources, queries: [localQuery, ...rewrites], first: first || match,
        items: await getItems(),
      })
      const hybrid = await hybridEvidence(lexical, candidates, localQuery, {
        shopId: shop._id, visibility: 'published', deadline: deadline - 700, trace,
        onRanking(ranking) {
          semanticRanking = ranking
          if (simple && trace.retrieval === 'vector' && !trace.conflict && !trace.incomplete) {
            localPolicy = corroboratedPolicy(localQuery, first, ranking)
          }
        },
      })
      // An explicit search rewrite can point to a product or a price row
      // even when the original question reads like a shop policy.
      if (rewrites.length || !simple || trace.conflict || trace.incomplete) return hybrid
      const review=await reviewPolicy(localQuery,sources,hybrid,deadline-500,semanticRanking)
      reviewed=true
      if(review.fallback) localPolicy=review.fallback
      if (review.compact) {
        trace.compactPolicy=true
        const allowed=review.rows.filter(row=>!policyConflict(row.answer || row.text,sources,faqs))
        if (review.direct && allowed[0]?.text===review.fallback) trace.directPolicy=true
        return allowed
      }
      return review.rows
    }
    if (containsPrivateDetails(original)) return { answer: 'Please ask without including personal contact or order details.' }
    return runOwnerAgentWithFallback(
      { invoke: () => createShopOwnerAgent(shop, config, {
        trace, usage, customerOnly, read: search, describeShop, getEvidence, reviewMatch,
      }).invoke(original) },
      async () => {
        if (simple && !reviewMatch && first) return first
        if (trace.conflict || trace.incomplete || trace.stage==='validation') return noKnowledgeAnswer
        if (!reviewed && simple && !localPolicy) {
          localPolicy=(await reviewPolicy(localQuery,sources,[],Date.now()+450)).fallback
        }
        if (localPolicy && !policyConflict(localPolicy,sources,faqs)) {
          trace.localReview=true
          return localPolicy
        }
        return (!trace.capped && statedUse(localQuery, sources)) || noKnowledgeAnswer
      },
    )
  }
  return { agent, describeShop, usage, calculate, topicAnswer: question => matchingTopic(question,faqs),
    suggest: question => suggestRate(question, sources, getItems) }
}

function createShopOwnerAgent(shop, { apiKey, modelName, timeoutMs }, { trace, read, describeShop, getEvidence, reviewMatch, usage, customerOnly }) {
  const allowSlots = !customerOnly || (shop.appointmentRequestsEnabled && shop.availabilityEnabled)
  const configuredService = allowSlots ? shop.availabilityServiceName?.trim() || '' : ''
  const validTimezone = isValidTimeZone(shop.timezone) ? shop.timezone : ''
  const agentTimezone = validTimezone || 'UTC'
  return createOwnerAgent({
    model: usage.wrap(new ChatGoogleGenerativeAI({
      apiKey,
      model: modelName,
      temperature: 0,
      maxOutputTokens: 256,
      maxRetries: 0,
    })),
    trace, timezone: agentTimezone, describeShop, getEvidence, reviewMatch,
    serviceName: configuredService,
    timeoutMs,
    searchKnowledge: async query => {
      const answer = await read(query)
      return { found: Boolean(answer), answer: answer || null }
    },
    searchCatalogue: async (query) => searchPublishedCatalogue(shop._id, query, customerOnly),
    checkAvailability: async (args) => allowSlots ? checkShopAvailability(shop, args) : { status: 'clarification', reason: 'noService' },
  })
}

app.post('/api/chat/preview', requireOwner, chatPreviewLimiter, optionalOwnerAgentLimiter, requireCsrf, requireDatabase, async (req, res) => {
  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : ''
  if (!question) return res.status(400).json({ error: 'Enter a question to preview.' })
  if (question.length > 500) return res.status(400).json({ error: 'Questions can be up to 500 characters.' })
  const diagnosticId = randomBytes(6).toString('hex')
  try {
    const shop = await getOrCreateOwnerShop(req.session.ownerId)
    if (process.env.NODE_ENV !== 'production') res.setHeader('X-ShopReply-Diagnostic-Id', diagnosticId)
    const trace = { start: Date.now(), path: 'standard', stage: 'initialization' }
    const agentRequested = req.body?.agentMode === true
    if (process.env.NODE_ENV !== 'production') res.setHeader('X-ShopReply-Agent-Request', agentRequested ? 'requested' : 'standard')
    const config = agentRequested ? readOwnerAgentConfiguration() : null
    const outcome = agentRequested ? ownerAgentRequestDisposition(req.body, config) : null
    const configured = outcome === 'configured'
    const { faqs, sources } = publishedKnowledge(shop)
    const exact = exactFaq(configured ? faqs : shop.faqs, question)
    const shared = configured ? sharedChat(shop, config, { faqs, sources, trace, surface: 'agent' }) : {}
    const result = withAppointmentOffer(shop, await chatGraph({
      surface: configured ? 'agent' : 'preview', shop, question, trace, exact, ...shared,
      scope: (configured ? 'agent:' : 'preview:') + req.sessionID, chatId: req.body.chatId,
      checkAvailability: (args, now) => checkShopAvailability(shop, args, now),
      knowledge: query => configured
        ? answerFromPublishedShop(query, faqs, sources, { shopId: shop._id, trace })
        : answerFromShop(query, shop, undefined, diagnosticId, trace),
    }))
    if (agentRequested) {
      await shared.usage?.record(result)
      if (configured) citationsFor(result,faqs,sources,trace)
      result.agentStatus = configured ? (result.agentStatus === 'unavailable' ? 'agent_failure' : 'used') : outcome
      reportOwnerAgentDiagnostic(res, diagnosticId, result.agentStatus, config, trace)
      if (!configured) {
        result.agentMessage = outcome === 'disabled'
          ? 'Agent preview is disabled in the backend; showing the standard preview.'
          : 'The agent Gemini key is not configured in the backend; showing the standard preview.'
      } else if (result.agentStatus === 'agent_failure') {
        result.agentMessage = 'The agent call failed. Using the local search of published information.'
      }
    }
    if (result.knowledgeGapOffered) {
      delete result.knowledgeGapOffered
      result.knowledgeGapOffer = createKnowledgeGapOffer(shop._id, req.sessionID, sessionSecret)
    }
    return res.json(result)
  } catch (error) {
    console.error('Could not generate chat preview.')
    res.status(503).json({ error: 'Could not load chat preview from your shop data.' })
  }
})

app.get('/api/public/widgets/:widgetId', publicWidgetLimiter, requireDatabase, async (req, res) => {
  const { widgetId } = req.params
  if (!widgetIdPattern.test(widgetId)) return res.status(404).json({ error: publicWidgetUnavailable })
  try {
    const shop = await Shop.findOne({ publicWidgetId: widgetId, widgetEnabled: true }).select('shopName widgetAgentEnabled callbackRequestsEnabled appointmentRequestsEnabled availabilityEnabled availabilityServiceName timezone')
    if (!shop) return res.status(404).json({ error: publicWidgetUnavailable })
    res.json({ shopName: shop.shopName, callbackRequestsEnabled: Boolean(shop.callbackRequestsEnabled),
      ...(shop.widgetAgentEnabled && publicAgentAvailable(readOwnerAgentConfiguration()) && { intelligentChat: true }),
      ...(shop.callbackRequestsEnabled && { replyEmailEnabled: emailConfiguration(process.env, app.locals.mailTransport).ready }), appointmentRequestsEnabled: Boolean(shop.appointmentRequestsEnabled), availabilityEnabled: Boolean(shop.availabilityEnabled), ...(shop.availabilityEnabled ? { availabilityServiceName: shop.availabilityServiceName || '' } : {}), timezone: shop.timezone || '' })
  } catch (error) {
    console.error('Could not load public widget.')
    res.status(503).json({ error: publicWidgetUnavailable })
  }
})

app.post('/api/public/widgets/:widgetId/callback-requests', callbackRequestLimiter, requireDatabase, (req, res) => {
  const { widgetId } = req.params
  if (!widgetIdPattern.test(widgetId)) return res.status(404).json({ error: publicWidgetUnavailable })
  return submitContactRequest(req, res, { publicWidgetId: widgetId, widgetEnabled: true, callbackRequestsEnabled: true })
})

async function submitContactRequest(req, res, scope, { privatePreview = false } = {}) {
  const { name, phone, consent, question = '', conversationToken = '', type: requestedType = 'callback', message: requestedMessage = '' } = req.body || {}
  const type = privatePreview ? 'human_handoff' : requestedType
  const message = privatePreview ? '' : requestedMessage
  const requestKey = req.get('Idempotency-Key') || ''
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) return res.status(400).json({ error: 'Enter a name up to 100 characters.' })
  if (typeof phone !== 'string' || phone.trim().length > 30 || !/^\+?[0-9][0-9\s().-]{6,28}[0-9]$/.test(phone.trim())) return res.status(400).json({ error: 'Enter a valid phone number.' })
  if (typeof message !== 'string' || message.trim().length > 500) return res.status(400).json({ error: 'The message can be up to 500 characters.' })
  if (!['callback', 'human_handoff'].includes(type)) return res.status(400).json({ error: 'Choose a valid request type.' })
  if (typeof question !== 'string' || question.trim().length > 500 || (type === 'human_handoff' && !question.trim())) return res.status(400).json({ error: 'Review a question up to 500 characters.' })
  if (!privatePreview && type === 'human_handoff' && (typeof conversationToken !== 'string' || !/^[a-f0-9]{64}$/i.test(conversationToken))) return res.status(400).json({ error: 'The conversation could not be verified. Please try again.' })
  if (consent !== true) return res.status(400).json({ error: 'Consent is required before sharing your details.' })
  if (!/^[a-f0-9-]{16,80}$/i.test(requestKey)) return res.status(400).json({ error: 'The request could not be verified. Please try again.' })
  // The prefix separates private retries from the public widget's accepted key format.
  const idempotencyKey = privatePreview ? `preview:${createHash('sha256').update(requestKey).digest('hex')}` : requestKey

  try {
    let invitation
    if (!privatePreview && type === 'human_handoff' && req.body.emailConsent === true) {
      const address = z.string().trim().max(254).email().safeParse(req.body.email)
      if (!address.success) return res.status(400).json({ error: 'Enter a valid email address for replies.' })
      if (!emailConfiguration(process.env, app.locals.mailTransport).ready) {
        return res.status(503).json({ error: 'Email is unavailable. Uncheck email to send your question and continue in chat.' })
      }
      invitation = verification(address.data)
    }
    const leadId = new mongoose.Types.ObjectId()
    const conversationId = type === 'human_handoff' ? new mongoose.Types.ObjectId() : null
    const tokenHash = type === 'human_handoff' ? hashConversationToken(privatePreview ? randomBytes(32).toString('hex') : conversationToken) : ''
    const lead = {
      _id: leadId,
      name: name.trim(),
      phone: phone.trim(),
      message: message.trim(),
      type,
      question: type === 'human_handoff' ? question.trim() : '',
      status: 'New',
      idempotencyKey,
    }
    const conversation = type === 'human_handoff' ? {
      _id: conversationId,
      leadId,
      tokenHash,
      ...(invitation && { ...invitation.fields, verificationAttemptAt: new Date() }),
      messages: [{ sender: 'visitor', text: question.trim(), idempotencyKey, createdAt: new Date() }],
    } : null
    const query = { ...scope, leads: { $not: { $elemMatch: { idempotencyKey } } } }
    const additions = {
      leads: lead, ...(conversation ? { conversations: conversation } : {}),
      ownerNotifications: conversation ? { _id: conversationId, kind: 'conversation' } : { _id: leadId, kind: 'callback' },
    }
    const shop = await Shop.findOneAndUpdate(query, {
      $push: additions,
    }, { returnDocument: 'after', runValidators: true, projection: { _id: 1, 'ownerAlert.email': 1, 'ownerAlert.verifiedAt': 1 } })
    if (!shop) {
      const duplicateScope = privatePreview ? scope : { publicWidgetId: scope.publicWidgetId }
      const duplicateShop = await Shop.findOne({ ...duplicateScope, 'leads.idempotencyKey': idempotencyKey }).select('leads conversations')
      const duplicateLead = duplicateShop?.leads.find((item) => item.idempotencyKey === idempotencyKey)
      if (duplicateLead) {
        if (type === 'human_handoff') {
          const duplicateConversation = duplicateShop.conversations.find((item) => item.leadId.equals(duplicateLead._id))
          if (!duplicateConversation || (!privatePreview && duplicateConversation.tokenHash !== tokenHash)) {
            return res.status(409).json({ error: privatePreview ? 'This handoff request was already submitted. Check Leads to continue.' : 'This handoff request was already submitted. Refresh the widget to continue.' })
          }
          return res.status(200).json({ success: true, conversationId: duplicateConversation._id.toString(),
            emailVerification: verificationView(duplicateConversation)?.state })
        }
        return res.status(200).json({ success: true })
      }
      return res.status(404).json({ error: privatePreview ? 'Your shop is unavailable. Reload the preview and try again.' : publicWidgetUnavailable })
    }
    // Only the winner of the atomic insert gets here. Never replay mail on a retry.
    if (conversation && shop.ownerAlert?.verifiedAt) {
      void sendOwnerAlert(shop.ownerAlert, conversationId, app.locals.mailTransport)
        .catch(() => console.warn('Owner conversation alert could not be sent.'))
    }
    const emailVerification = invitation && await invite(scope.publicWidgetId, conversationId, invitation, app.locals.mailTransport)
    res.status(201).json({ success: true, emailVerification, ...(conversation ? { conversationId: conversationId.toString() } : {}) })
  } catch {
    console.error('Could not save contact request.')
    res.status(503).json({ error: 'Could not save your request. Please try again.' })
  }
}

app.post('/api/public/widgets/:widgetId/conversations/:conversationId/resend-verification', resendVerificationLimiter, requireDatabase, async (req, res) => {
  const { widgetId, conversationId } = req.params
  const token = req.get('X-Conversation-Token') || ''
  if (!widgetIdPattern.test(widgetId) || !mongoose.isObjectIdOrHexString(conversationId) || !/^[a-f0-9]{64}$/i.test(token)) {
    return res.sendStatus(404)
  }
  try {
    const result = await resendVerification(widgetId, conversationId, token, app.locals.mailTransport)
    if (!result) return res.sendStatus(404)
    return res.set('Cache-Control', 'no-store').json({ verification: result })
  } catch { return res.sendStatus(503) }
})

app.post('/api/public/widgets/:widgetId/conversations/:conversationId/verify-email', publicConversationLimiter, requireDatabase, async (req, res) => {
  const { widgetId, conversationId } = req.params
  const token = req.get('X-Conversation-Token') || ''
  try {
    if (widgetIdPattern.test(widgetId) && mongoose.isObjectIdOrHexString(conversationId) && /^[a-f0-9]{64}$/.test(token)
      && await verify(widgetId, conversationId, token)) return res.sendStatus(204)
    res.sendStatus(404)
  } catch { res.sendStatus(503) }
})

app.get('/api/public/widgets/:widgetId/conversations/:conversationId', publicConversationLimiter, requireDatabase, async (req, res) => {
  const { widgetId, conversationId } = req.params
  const token = req.get('X-Conversation-Token') || ''
  if (!widgetIdPattern.test(widgetId) || !mongoose.isValidObjectId(conversationId) || !/^[a-f0-9]{64}$/i.test(token)) {
    return res.status(404).json({ error: 'Conversation not found.' })
  }
  try {
    const shop = await Shop.findOne({
      publicWidgetId: widgetId,
      widgetEnabled: true,
      conversations: { $elemMatch: { _id: conversationId, ...visitorAccess(hashConversationToken(token)) } },
    }).select('conversations')
    const conversation = shop?.conversations.find((item) => item._id.toString() === conversationId)
    if (!conversation) return res.status(404).json({ error: 'Conversation not found.' })
    res.json({ messages: serializeConversation(conversation).messages,
      ...(conversation.tokenHash === hashConversationToken(token) && { verification: verificationView(conversation) }) })
  } catch {
    console.error('Could not load public conversation.')
    res.status(503).json({ error: 'Could not load this conversation. Please try again.' })
  }
})

app.post('/api/public/widgets/:widgetId/conversations/:conversationId/messages', publicConversationLimiter, requireDatabase, async (req, res) => {
  const { widgetId, conversationId: conversationIdValue } = req.params
  const token = req.get('X-Conversation-Token') || ''
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : ''
  const idempotencyKey = req.get('Idempotency-Key') || ''
  if (!widgetIdPattern.test(widgetId) || !mongoose.isValidObjectId(conversationIdValue) || !/^[a-f0-9]{64}$/i.test(token)) {
    return res.status(404).json({ error: 'Conversation not found.' })
  }
  if (!text || text.length > 2000) return res.status(400).json({ error: 'Enter a message up to 2,000 characters.' })
  if (!/^[a-f0-9-]{16,80}$/i.test(idempotencyKey)) return res.status(400).json({ error: 'The message could not be verified. Please try again.' })
  try {
    const conversationId = new mongoose.Types.ObjectId(conversationIdValue)
    const tokenHash = hashConversationToken(token)
    const message = { sender: 'visitor', text, idempotencyKey, createdAt: new Date() }
    const shop = await Shop.findOneAndUpdate(
      {
        publicWidgetId: widgetId,
        widgetEnabled: true,
        conversations: { $elemMatch: { _id: conversationId, ...visitorAccess(tokenHash), messages: { $not: { $elemMatch: { idempotencyKey } } } } },
      },
      { $push: { 'conversations.$.messages': message } },
      { returnDocument: 'after', runValidators: true, projection: { conversations: 1 } },
    )
    let conversation = shop?.conversations.find((item) => item._id.equals(conversationId))
    if (!conversation) {
      const duplicateShop = await Shop.findOne({
        publicWidgetId: widgetId,
        widgetEnabled: true,
        conversations: { $elemMatch: { _id: conversationId, ...visitorAccess(tokenHash) } },
      }).select('conversations')
      conversation = duplicateShop?.conversations.find((item) => item._id.equals(conversationId))
      if (!conversation || !conversation.messages.some((item) => item.idempotencyKey === idempotencyKey)) {
        return res.status(404).json({ error: 'Conversation not found.' })
      }
    }
    res.json({ messages: serializeConversation(conversation).messages })
  } catch {
    console.error('Could not save public conversation message.')
    res.status(503).json({ error: 'Could not send your message. Please try again.' })
  }
})

app.post('/api/public/widgets/:widgetId/appointment-requests/:requestId/verify-email', appointmentStatusLimiter, requireDatabase, async (req, res) => {
  const { widgetId, requestId } = req.params
  const token = req.body?.token
  res.set('Cache-Control', 'no-store')
  try {
    if (widgetIdPattern.test(widgetId) && mongoose.isObjectIdOrHexString(requestId)
      && typeof token === 'string' && /^[a-f0-9]{64}$/.test(token)
      && await verifyAppointmentEmail(widgetId, requestId, token, app.locals.mailTransport)) return res.sendStatus(204)
    res.sendStatus(404)
  } catch { res.sendStatus(503) }
})

// Use a body-only lookup so access logs never need to contain a bearer credential.
app.post('/api/public/appointment-status', (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
}, appointmentStatusLimiter, requireDatabase, async (req, res) => {
  const { widgetId, token } = req.body || {}
  const invalid = () => res.status(404).json({ error: 'This appointment status link is invalid or unavailable.' })
  if (typeof widgetId !== 'string' || !widgetIdPattern.test(widgetId)) return invalid()
  const hash = appointmentTokenHash(widgetId, token)
  if (!hash) return invalid()
  try {
    // Read the decision and its exact reservation from one snapshot. Only the
    // public fields leave MongoDB, even if the shop has other appointments.
    const [result] = await Shop.aggregate([
      { $match: { publicWidgetId: widgetId, 'appointmentRequests.statusTokenHash': hash } },
      { $project: {
        shopName: 1, reservedSlots: 1,
        item: { $first: { $filter: {
          input: '$appointmentRequests', as: 'entry', cond: { $eq: ['$$entry.statusTokenHash', hash] },
        } } },
      } },
      { $project: {
        _id: 0, shopName: 1, service: '$item.service', preferredAt: '$item.preferredAt',
        timezone: '$item.timezone', status: '$item.status',
        slotReserved: { $and: [
          { $eq: ['$item.status', 'Confirmed'] },
          { $eq: ['$item.availabilityManaged', true] },
          { $anyElementTrue: [{ $map: {
            input: { $ifNull: ['$reservedSlots', []] }, as: 'slot',
            in: { $and: [
              { $eq: ['$$slot.requestId', '$item._id'] },
              { $eq: ['$$slot.slotStart', '$item.preferredAt'] },
            ] },
          } }] },
        ] },
      } },
    ])
    if (!result) return invalid()
    res.json(result)
  } catch {
    res.status(503).json({ error: 'Could not check your appointment. Please try again.' })
  }
})

app.post('/api/public/widgets/:widgetId/appointment-requests', appointmentRequestLimiter, requireDatabase, (req, res) => {
  const { widgetId } = req.params
  if (!widgetIdPattern.test(widgetId)) return res.status(404).json({ error: publicWidgetUnavailable })
  return submitAppointmentRequest(req, res, { publicWidgetId: widgetId, widgetEnabled: true, appointmentRequestsEnabled: true })
})

async function submitAppointmentRequest(req, res, scope, { assisted = false } = {}) {
  const { service, date, time, slotStart, timezone, name, phone, consent } = req.body || {}
  const idempotencyKey = req.get('Idempotency-Key') || ''
  if (typeof service !== 'string' || !service.trim() || service.trim().length > 120) return res.status(400).json({ error: 'Enter a service up to 120 characters.' })
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) return res.status(400).json({ error: 'Enter a name up to 100 characters.' })
  if (typeof phone !== 'string' || phone.trim().length > 30 || !/^\+?[0-9][0-9\s().-]{6,28}[0-9]$/.test(phone.trim())) return res.status(400).json({ error: 'Enter a valid phone number.' })
  if (consent !== true) return res.status(400).json({ error: 'Consent is required before sharing your details.' })
  if (!/^[a-f0-9-]{16,80}$/i.test(idempotencyKey)) return res.status(400).json({ error: 'The request could not be verified. Please try again.' })
  // Older clients and assisted submissions have no visitor status link.
  const withLink = !assisted && req.body.statusToken !== undefined
  const statusTokenHash = withLink && appointmentTokenHash(scope.publicWidgetId, req.body.statusToken)
  if (withLink && !statusTokenHash) return res.status(400).json({ error: 'The request could not be verified. Please try again.' })
  const optIn = !assisted && req.body.emailConsent === true
  const address = optIn && z.string().trim().max(254).email().safeParse(req.body.email)
  if (optIn && (!withLink || !address.success)) return res.status(400).json({ error: 'Check your email address and appointment status link.' })
  try {
    const shop = await Shop.findOne(scope).select('timezone availabilityEnabled availabilityServiceName weeklyWorkingHours reservedSlots')
    if (!shop || !isValidTimeZone(shop.timezone)) {
      return res.status(404).json({ error: assisted ? 'Appointment requests are unavailable for this shop.' : publicWidgetUnavailable })
    }
    const tokenMatches = [{ statusTokenHash }, { submissionTokenHash: statusTokenHash }]
    const duplicateQuery = {
      _id: shop._id, ...scope,
      appointmentRequests: { $elemMatch: { idempotencyKey, ...(withLink && { $or: tokenMatches }) } },
    }
    async function returnDuplicate() {
      const saved = await Shop.findOne(duplicateQuery, { 'appointmentRequests.$': 1 })
      const item = saved?.appointmentRequests[0]
      if (!item) return false
      // A retry key alone never authorizes disclosure of a private receipt.
      if (withLink && item.submissionTokenHash && item.submissionTokenHash === statusTokenHash) {
        res.set('Cache-Control', 'no-store')
        res.json({ success: true, statusToken: receiptToken(scope.publicWidgetId, item), emailVerification: 'existing' })
      } else res.json({ success: true })
      return true
    }
    if ((assisted || withLink) && await returnDuplicate()) return
    if (assisted && (timezone !== shop.timezone || service.trim() !== shop.availabilityServiceName)) {
      return res.status(409).json({ error: 'The shop service or timezone changed. Check availability again.' })
    }
    let preferredAt
    let availabilityManaged = false
    let scheduleSlot
    if (shop.availabilityEnabled) {
      if (!shop.availabilityServiceName || service.trim() !== shop.availabilityServiceName) return res.status(400).json({ error: 'Choose the service offered by this shop.' })
      if (typeof slotStart !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(slotStart)) return res.status(400).json({ error: 'Choose an available time from the shop schedule.' })
      preferredAt = new Date(slotStart)
      if (!Number.isFinite(preferredAt.getTime()) || preferredAt.toISOString() !== slotStart || preferredAt.getTime() <= Date.now() || (assisted && preferredAt.getTime() % 60000 !== 0)) return res.status(400).json({ error: 'Choose a valid future time.' })
      scheduleSlot = slotFitsSchedule(preferredAt, shop.timezone, shop.weeklyWorkingHours || [])
      if (!scheduleSlot) return res.status(400).json({ error: 'That time is outside the shop’s current working hours.' })
      if ((shop.reservedSlots || []).some((reservation) => new Date(reservation.slotStart).getTime() === preferredAt.getTime())) return res.status(409).json({ error: 'That time is no longer available. Choose another slot.' })
      availabilityManaged = true
    } else {
      preferredAt = parseFutureAppointment(date, time, shop.timezone)
      if (!preferredAt) return res.status(400).json({ error: 'Choose a valid future date and time in the shop’s timezone.' })
    }
    const appointmentId = new mongoose.Types.ObjectId()
    let notification
    if (optIn) {
      try { notification = prepareNotification(scope.publicWidgetId, appointmentId, address.data, statusTokenHash) }
      catch { /* Missing mail settings must not block a request. */ }
    }
    const updatedShop = await Shop.findOneAndUpdate({
      _id: shop._id, ...scope,
      ...(assisted && { availabilityServiceName: service.trim(), $expr: { $lt: ['$$NOW', preferredAt] } }),
      ...(availabilityManaged && {
        availabilityEnabled: true,
        timezone: shop.timezone,
        weeklyWorkingHours: { $elemMatch: { dayOfWeek: scheduleSlot.dayOfWeek, enabled: true, startTime: { $lte: scheduleSlot.time }, endTime: { $gte: scheduleSlot.endTime } } },
        reservedSlots: { $not: { $elemMatch: { slotStart: preferredAt } } },
      }),
      appointmentRequests: { $not: { $elemMatch: withLink ? { $or: [{ idempotencyKey }, ...tokenMatches] } : { idempotencyKey } } },
    }, { $push: { ownerNotifications: { _id: appointmentId, kind: 'appointment' }, appointmentRequests: {
      _id: appointmentId,
      service: service.trim(), preferredAt, timezone: shop.timezone,
      name: name.trim(), phone: phone.trim(), status: 'Pending', availabilityManaged, idempotencyKey,
      ...(withLink && { statusTokenHash }),
      ...notification?.fields,
    } } }, { returnDocument: 'after', runValidators: true, projection: { _id: 1 } })
    if (!updatedShop) {
      if (await returnDuplicate()) return
      if (assisted) return res.status(409).json({ error: 'That time is no longer available. Check availability again.' })
      return res.status(404).json({ error: publicWidgetUnavailable })
    }
    if (optIn) {
      res.set('Cache-Control', 'no-store')
      const emailVerification = notification ? await notification.invite(app.locals.mailTransport) : 'failed'
      return res.status(201).json({ success: true, emailVerification, statusToken: notification?.statusToken })
    }
    res.status(201).json({ success: true })
  } catch {
    console.error('Could not save appointment request.')
    res.status(503).json({ error: 'Could not save your appointment request. Please try again.' })
  }
}

app.get('/api/public/widgets/:widgetId/availability', publicWidgetLimiter, requireDatabase, async (req, res) => {
  const { widgetId } = req.params
  if (!widgetIdPattern.test(widgetId)) return res.status(404).json({ error: publicWidgetUnavailable })
  const { date } = req.query
  try {
    const shop = await Shop.findOne({ publicWidgetId: widgetId, widgetEnabled: true, appointmentRequestsEnabled: true, availabilityEnabled: true }).select('timezone availabilityServiceName weeklyWorkingHours reservedSlots')
    if (!shop || !isValidTimeZone(shop.timezone)) return res.status(404).json({ error: publicWidgetUnavailable })
    res.json({ service: shop.availabilityServiceName || '', durationMinutes: 30, timezone: shop.timezone, slots: buildAvailableSlots(String(date || ''), shop.timezone, shop.weeklyWorkingHours || [], shop.reservedSlots || []) })
  } catch {
    console.error('Could not load public appointment availability.')
    res.status(503).json({ error: publicWidgetUnavailable })
  }
})

app.post('/api/public/widgets/:widgetId/chat', publicWidgetLimiter, requireDatabase, async (req, res) => {
  const { widgetId } = req.params
  if (!widgetIdPattern.test(widgetId)) return res.status(404).json({ error: publicWidgetUnavailable })
  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : ''
  if (!question) return res.status(400).json({ error: 'Enter a question.' })
  if (question.length > 500) return res.status(400).json({ error: 'Questions can be up to 500 characters.' })
  try {
    const shop = await Shop.findOne({ publicWidgetId: widgetId, widgetEnabled: true })
      .select('shopName widgetAgentEnabled faqs publishedFaqKeys knowledgeSources.published knowledgeSources.publishedContent knowledgeSources.fromReply knowledgeSources.publishedQuestion callbackRequestsEnabled appointmentRequestsEnabled availabilityEnabled availabilityServiceName timezone weeklyWorkingHours reservedSlots.slotStart')
    if (!shop) return res.status(404).json({ error: publicWidgetUnavailable })
    const { faqs, sources } = publishedKnowledge(shop)
    const trace = {}
    const config = readOwnerAgentConfiguration()
    const shared = shop.widgetAgentEnabled && publicAgentAvailable(config)
      ? sharedChat(shop, config, { faqs, sources, trace, surface: 'widget' }) : {}
    const result = await chatGraph({
      surface: 'widget', shop, scope: 'widget:' + widgetId, chatId: req.body.chatId, question, trace, ...shared,
      exact: exactFaq(faqs, question),
      checkAvailability: (args, now) => checkShopAvailability(shop, args, now),
      async knowledge(query) {
        const answer = await answerFromPublishedShop(query, faqs, sources, { shopId: shop._id, trace })
        if (shared.agent || answer || query !== question || trace.conflict || trace.incomplete) return answer
        if (req.body.installTest === true) return widgetPilot(widgetId, question, sources, readOwnerAgentConfiguration())
        if (process.env.SHOPREPLY_WIDGET_PILOT_ENABLED === 'true' && widgetId === process.env.SHOPREPLY_WIDGET_PILOT_ID?.trim()) {
          pilotReason('missing_install_marker')
        }
        return null
      },
    })
    if (shared.agent) {
      await shared.usage.record(result)
      citationsFor(result,faqs,sources,trace)
      delete result.agentStatus
      delete result.agentMessage
      delete result.knowledgeGapOffered
      if (!shop.callbackRequestsEnabled && result.handoffOffered) {
        delete result.handoffOffered
        if (result.answer === replyWording(result.replyLanguage || 'en').handoff) result.answer = noKnowledgeAnswer
      }
    }
    res.json({ shopName: shop.shopName, ...withAppointmentOffer(shop, result) })
  } catch (error) {
    console.error('Could not answer public widget question.')
    res.status(503).json({ error: publicWidgetUnavailable })
  }
})

app.use((error, req, res, next) => {
  if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body must be valid JSON.' })
  if (error.type === 'entity.too.large') return res.status(413).json({ error: req.get('Content-Type')?.toLowerCase().startsWith('application/pdf') ? 'PDF files must be 10 MB or smaller.' : 'Request body is too large.' })
  if (!pdfRawBodyErrors.has(error)) console.error('Unhandled API error.')
  res.status(500).json({ error: 'Unexpected server error.' })
})

export async function connectDatabase(uri = process.env.MONGODB_URI?.trim(), options = {}) {
  if (!uri) throw new Error('MONGODB_URI is not configured')
  storesReady = false
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000, ...options })
  sessionStore.setPersistentStore(MongoStore.create({ client: mongoose.connection.getClient(), collectionName: 'sessions' }))
  await Promise.all([User.init(), AuthChallenge.init()])
  storesReady = true
  return mongoose.connection
}

export function startServer() {
  const server = app.listen(port, host, () => {
    console.log(`ShopReply API listening on http://${host}:${port}`)
    const mongoUri = process.env.MONGODB_URI?.trim()
    if (!mongoUri) {
      console.warn('MongoDB is not connected. Set MONGODB_URI in backend/.env to enable account and shop routes.')
      return
    }
    connectDatabase(mongoUri)
      .then(() => {
        console.log('MongoDB connected.')
        scheduleIndexing()
        const timer = setInterval(scheduleIndexing, 60000)
        timer.unref()
        server.once('close', () => clearInterval(timer))
      })
      .catch((error) => console.error('MongoDB connection failed. Check backend/.env and database network access.'))
  })
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) startServer()

export default app
