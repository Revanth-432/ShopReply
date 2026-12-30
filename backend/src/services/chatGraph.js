import { tool } from '@langchain/core/tools'
import { Annotation, END, START, StateGraph } from '@langchain/langgraph'
import { z } from 'zod'
import { priceSubject } from './businessFacts.js'
import { catalogueChat } from './catalogueChat.js'
import { answerWithMemory } from './chatMemory.js'
import { noKnowledgeAnswer } from './knowledgeSearch.js'
import { mixedQuestion, mixedReply } from './mixedChat.js'
import { formatAgentAvailability, replyWording } from './ownerAgentLanguage.js'

const State = Annotation.Root({
  plan: Annotation(), result: Annotation(), slot: Annotation(),
})
const human = /\b(?:speak|talk|connect|chat|ask|contact|reach|transfer)(?: me)?(?: to| with)? (?:an? |the |your )?(?:real |live )?(?:human|person|staff|team|owner|agent|representative)\b|^(?:human|real person|live agent|customer support)[.!? ]*$|మనిషితో|प्रतिनिधि से/iu
const book = /\b(?:book|reserve|schedule|booking|request an appointment)\b/i
const datePattern = /\b(?:today|tomorrow|repu|aaj|kal|\d{4}-\d{2}-\d{2})\b|రేపు|ఈరోజు|कल|आज/iu
const clockPattern = /\b(\d{1,2})(?::([0-5]\d))?\s*([ap]\.?m\.?)?(?![\d:])/i

function localDate(term, timezone, now) {
  if (!term || !timezone) return null
  if (/^\d/.test(term)) return term
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now).map(({ type, value }) => [type, value]))
  const tomorrow = /^(tomorrow|repu|kal|రేపు|कल)$/i.test(term)
  return new Date(Date.UTC(+parts.year, +parts.month-1, +parts.day + Number(tomorrow))).toISOString().slice(0, 10)
}

function schedule(question, shop, now) {
  if (!shop.appointmentRequestsEnabled || !shop.availabilityEnabled || !shop.timezone) return null
  const parts = question.split(/(?:[?।]+\s*|\s+(?:and|also)\s+|[,;]\s*)(?=.+)/i)
  const timePart = parts.find(p => datePattern.test(p) || /\bslots?\b/i.test(p))
  if (!timePart || !(/\b(?:slot|free|available|availability|appointment|openings?)\b/i.test(timePart) ||
    book.test(timePart) || /స్లాట్|स्लॉट/.test(timePart))) return null
  const dateWord = timePart.match(datePattern)?.[0]
  const service = shop.availabilityServiceName || ''
  const rest = timePart.replace(datePattern,' ').toLowerCase()
  const named = service && rest.includes(service.toLowerCase())
  const details = named ? rest.replace(service.toLowerCase(), ' ') : rest
  const clock = details.match(clockPattern)
  let time = null
  if (clock && (clock[2] || clock[3])) {
    const [,h,m='00',period] = clock
    if (period ? +h >= 1 && +h <= 12 : +h < 24) {
      const hour = period ? (+h % 12) + (/p/i.test(period) ? 12 : 0) : +h
      time = String(hour).padStart(2, '0') + ':' + m
    }
  }
  const other = parts.filter(p => p !== timePart).join(' ').trim()
  const extra = details.replace(clockPattern,' ')
    .replace(/\b(?:a|an|the|with|is|there|you|any|do|have|are|your|my|can|i|want|would|like|to|it|for|me|please|at|on|in|book|reserve|schedule|booking|appointment|request|free|slots?|availability|available|openings?|ki|ko|kya|hai|undha|unda|kavali|chahiye)\b|స్లాట్|ఉందా|కి|సమయం|బుక్|చేయండి|स्लॉट|है|क्या|बजे|बुक|करें/giu, ' ')
    .replace(/[^\p{L}\p{N}]/gu, '')
  const subject = other && priceSubject(mixedQuestion(other).question)
  const mismatch = subject && subject !== service.toLowerCase()
  return {
    query: other, wantsBooking: /\b(?:book|reserve|schedule|request an appointment)\b|బుక్|बुक/i.test(timePart),
    args: {
      date: localDate(dateWord, shop.timezone, now), time, serviceName: named ? service : null,
      serviceChoice: extra || mismatch ? 'ambiguous' : named ? 'matched' : 'single_service',
    },
  }
}

// Tools close over the server's current shop and visibility. No model- or
// browser-supplied scope, write tool, transcript or contact form enters here.
export async function chatGraph({ shop, scope, chatId, question, knowledge, checkAvailability,
  agent, trace = {}, now = new Date(), exact, surface }) {
  const started = Date.now()
  const local = mixedQuestion(question)
  const language = local.language || 'en'
  const isPublic = surface === 'widget'
  const canHandoff = !isPublic || shop.callbackRequestsEnabled
  const lookup = tool(async ({ query }) => JSON.stringify(await knowledge(query) ?? null), {
    name: 'searchKnowledge', description: 'Search the current shop for supporting evidence.',
    schema: z.object({ query: z.string().trim().min(1).max(520) }).strict(),
  })
  const catalogue = tool(async ({ query }) => {
    const match = await catalogueChat(shop._id, query, surface === 'agent')
    if (surface === 'agent' && match?.results) match.results = match.results.slice(0, 3)
    return JSON.stringify(match)
  }, {
    name: 'searchCatalogue', description: 'Read catalogue items with current visibility, name and budget checks.',
    schema: z.object({ query: z.string().min(1).max(1000) }).strict(),
  })
  const slots = tool(async args => JSON.stringify(checkAvailability(args, now)), {
    name: 'checkAvailability', description: 'Read the current shop schedule. Never reserve time.',
    schema: z.object({
      serviceName: z.string().max(120).nullable(),
      serviceChoice: z.enum(['matched','single_service','ambiguous']),
      date: z.string().regex(/^\d{4}-\d\d-\d\d$/).nullable(),
      time: z.string().regex(/^\d\d:\d\d$/).nullable(),
    }).strict(),
  })
  const graph = new StateGraph(State)
    .addNode('route', async () => {
      const appointment = schedule(question, shop, now)
      // The configured private classifier can handle more complex phrasing.
      const useModel = agent && !appointment && !priceSubject(local.question)
      if (exact && (!useModel || chatId)) {
        trace.retrieval = 'exact'
        return { result: await answerWithMemory({ shop, scope, question, chatId, exact }) }
      }
      if (human.test(question) && !useModel) {
        return { result: canHandoff
          ? { answer: replyWording(language).handoff, handoffOffered: true }
          : { answer: noKnowledgeAnswer } }
      }
      return { plan: appointment || { query: question, classify: Boolean(useModel) } }
    })
    .addNode('conversation', async ({ plan }) => {
      let agentReply
      const read = async query => query?.trim() && query.length <= 520
        ? JSON.parse(await lookup.invoke({ query })) : null
      if (plan.classify && !chatId) {
        const response = await agent(question, read)
        return { result: exact ? mixedReply({ answer: exact }, language, question) : response }
      }
      const result = await answerWithMemory({
        shop, scope, chatId, question: plan.query,
        catalogue: async query => JSON.parse(await catalogue.invoke({ query })),
        knowledge: async query => {
          if (plan.classify && query === local.question) {
            agentReply = await agent(question, read)
            return agentReply.answer
          }
          return read(query)
        },
      })
      return { result: agentReply || result }
    })
    .addNode('booking', async ({ plan }) => {
      const slot = JSON.parse(await slots.invoke(plan.args))
      return { slot }
    })
    .addNode('ground', ({ result, slot, plan }) => {
      const reply = { ...result }
      if (reply.catalogue) trace.retrieval = 'catalogue'
      const missing = reply.unanswered || reply.answer === noKnowledgeAnswer
      if (slot) {
        reply.answer = [reply.answer, formatAgentAvailability(slot, language)].filter(Boolean).join('\n\n')
        if (plan.wantsBooking && slot.status === 'available') reply.appointmentSlot = slot
      }
      if (canHandoff && (missing || slot?.status === 'clarification')) reply.handoffOffered = true
      if (missing && agent && !slot && priceSubject(local.question)) reply.knowledgeGapOffered = true
      if (isPublic && missing && !slot) delete reply.handoffOffered // widget already offers this on fallback
      if (!isPublic && language !== 'en') reply.replyLanguage ??= language
      return { result: reply }
    })
    .addEdge(START,'route')
    .addConditionalEdges('route', ({ plan }) => !plan ? 'ground' : plan.query ? 'conversation' : 'booking',
      ['ground','conversation','booking'])
    .addConditionalEdges('conversation', ({ plan }) => plan.args ? 'booking' : 'ground', ['booking','ground'])
    .addEdge('booking','ground').addEdge('ground',END).compile()

  const { result } = await graph.invoke({ plan: null }, { recursionLimit: 6 })
  if (process.env.NODE_ENV !== 'production' || process.env.SHOPREPLY_RETRIEVAL_METRICS === 'true') {
    console.info('[shopreply.retrieval]', JSON.stringify({
      surface, path: trace.retrieval || trace.path || 'dialogue', candidates: trace.candidates,
      diskHits: trace.diskHits, storage: trace.storage, incomplete: trace.incomplete,
      conflict: trace.conflict, providerAttempts: trace.attempts || 0,
      outcome: result.unanswered || result.answer === noKnowledgeAnswer || result.knowledgeGapOffered ? 'miss'
        : result.handoffOffered ? 'handoff' : result.appointmentSlot ? 'review' : 'answered',
      elapsedMs: Date.now() - started,
    }))
  }
  return result
}
