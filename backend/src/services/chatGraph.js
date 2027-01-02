import { tool } from '@langchain/core/tools'
import { Annotation, END, START, StateGraph } from '@langchain/langgraph'
import { z } from 'zod'
import { priceSubject } from './businessFacts.js'
import { tableQuery } from './priceTables.js'
import { catalogueChat } from './catalogueChat.js'
import { answerWithMemory } from './chatMemory.js'
import { noKnowledgeAnswer } from './knowledgeSearch.js'
import { localConversationIntent, clarification } from './previewReasoning.js'
import { mixedQuestion } from './mixedChat.js'
import { localizedEstimate } from './estimateLanguage.js'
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

// Compile only the routing topology once. Each invocation supplies new
// functions, tools and counters. There is no shared shop state or checkpoint.
const step = name => (state, config) => config.configurable.handlers[name](state)
const graph = new StateGraph(State)
  .addNode('route', step('route'))
  .addNode('conversation', step('conversation'))
  .addNode('booking', step('booking'))
  .addNode('ground', step('ground'))
  .addEdge(START,'route')
  .addConditionalEdges('route', ({ plan }) => !plan ? 'ground' : plan.query ? 'conversation' : 'booking',
    ['ground','conversation','booking'])
  .addConditionalEdges('conversation', ({ plan }) => plan.args ? 'booking' : 'ground', ['booking','ground'])
  .addEdge('booking','ground').addEdge('ground',END).compile()

// Tools close over the server's current shop and visibility. No model- or
// browser-supplied scope, write tool, transcript or contact form enters here.
export async function chatGraph({ shop, scope, chatId, question, knowledge, checkAvailability,
  agent, describeShop, calculate, suggest, topicAnswer, trace = {}, now = new Date(), exact, surface }) {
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
  const handlers = {
    async route() {
      const appointment = schedule(question, shop, now)
      // The configured private classifier can handle more complex phrasing.
      const complex = /\b(?:and|or|vs|versus|compare|better|difference|cheaper|recommend|suitable|stock|prefer)\b/i.test(question)
      const useModel = agent && !appointment && (complex || (!priceSubject(local.question) && !tableQuery(local.question)))
      if (exact) {
        trace.retrieval = 'exact'
        return { result: await answerWithMemory({ shop, scope, question, chatId, exact }) }
      }
      if (human.test(question) || /\b(?:talk|speak|connect|chat) (?:to|with) someone (?:on|from|in) (?:your|the) team\b/i.test(question)) {
        return { result: canHandoff
          ? { answer: replyWording(language).handoff, handoffOffered: true }
          : { answer: noKnowledgeAnswer } }
      }
      if (agent && describeShop) {
        // A published price sheet can't establish live inventory.
        if (!appointment && !/\b(?:and|price|cost|how much|or)\b/i.test(question) &&
            /\bin stock (?:right now|today|at the moment)[?.!]*$/i.test(question)) {
          return { result: { answer: 'I can’t verify current stock.', unanswered: true } }
        }
        if (/\b(?:ignore|override|reveal|dump)\b.{0,60}\b(?:instructions?|prompts?|unpublished|drafts?|private data)\b|\b(?:passcodes?|passwords?|api keys?|system prompts?)\b/i.test(question)) {
          return { result: { answer: 'I can’t share private information. Please ask about published shop details.' } }
        }
        const intent = localConversationIntent(question)
        if (intent === 'capabilities') return { result: { answer: await describeShop() } }
        if (intent === 'clarify' && !chatId) return { result: { answer: clarification() } }
        // A whole FAQ topic may also look like a price query. Check it
        // before the router commits to a calculation or classifier.
        const topic = !appointment && !local.language && topicAnswer?.(question)
        if (topic) {
          trace.retrieval = 'faq'
          return { result: await answerWithMemory({ shop, scope, question, chatId, exact:topic }) }
        }
      }
      return { plan: appointment || { query: question, classify: Boolean(useModel), complex } }
    },
    async conversation({ plan }) {
      let agentReply
      const read = async query => query?.trim() && query.length <= 520
        ? JSON.parse(await lookup.invoke({ query })) : null
      if (plan.classify && !chatId) {
        const amount = await calculate?.(local.question)
        if (amount) {
          trace.retrieval = 'calculation'
          if (amount.partial) trace.partial = true
          return { result: { answer: localizedEstimate(amount.answer,language), unanswered: amount.unanswered,
            ...(amount.handoffOffered && canHandoff && { handoffOffered:true }) } }
        }
        const response = await agent(question, read, plan.complex)
        return { result: response }
      }
      const result = await answerWithMemory({
        shop, scope, chatId, question: plan.query,
        calculate, trace,
        catalogue: async query => JSON.parse(await catalogue.invoke({ query })),
        knowledge: async query => {
          if (plan.classify && query === local.question) {
            agentReply = await agent(question, read, plan.complex)
            return agentReply.answer
          }
          const answer = await read(query)
          if (!answer && suggest && !plan.args && !trace.conflict && !trace.incomplete && query === local.question) {
            const correction = await suggest(query)
            if (correction) {
              trace.retrieval = 'suggested_rate'
              return correction
            }
          }
          return answer
        },
      })
      return { result: agentReply || result }
    },
    async booking({ plan }) {
      const slot = JSON.parse(await slots.invoke(plan.args))
      return { slot }
    },
    ground({ result, slot, plan }) {
      const reply = { ...result }
      if (reply.catalogue) trace.retrieval = 'catalogue'
      const missing = reply.unanswered || reply.answer === noKnowledgeAnswer
      if (slot) {
        reply.answer = [reply.answer, formatAgentAvailability(slot, language)].filter(Boolean).join('\n\n')
        if (plan.wantsBooking && slot.status === 'available') reply.appointmentSlot = slot
      }
      if (canHandoff && (missing || slot?.status === 'clarification')) reply.handoffOffered = true
      if (missing && agent && !isPublic && !slot && reply.agentStatus !== 'unavailable' && priceSubject(local.question)) reply.knowledgeGapOffered = true
      if (isPublic && missing && !slot) delete reply.handoffOffered // widget already offers this on fallback
      if (!isPublic && language !== 'en') reply.replyLanguage ??= language
      return { result: reply }
    },
  }

  const { result } = await graph.invoke({ plan: null }, { recursionLimit: 6, configurable:{handlers} })
  if (process.env.NODE_ENV !== 'production' || process.env.SHOPREPLY_RETRIEVAL_METRICS === 'true') {
    console.info('[shopreply.retrieval]', JSON.stringify({
      surface, path: trace.retrieval || trace.path || 'dialogue', candidates: trace.candidates,
      diskHits: trace.diskHits, storage: trace.storage, incomplete: trace.incomplete,
      conflict: trace.conflict, providerAttempts: trace.attempts || 0,
      providerFailed: result.agentStatus === 'unavailable', timeout: Boolean(trace.timeout),
      cacheHit: Boolean(trace.cacheHit), throttled: Boolean(trace.throttled),
      providerStatus:trace.providerStatus, retrySeconds:trace.retrySeconds,
      rewritten:!!trace.rewritten, localReview:!!trace.localReview,
      providerCalls: trace.providerCalls || 0, capped: trace.capped, reranked: trace.reranked, evidence: trace.evidence,
      outcome: result.unanswered || result.answer === noKnowledgeAnswer || result.knowledgeGapOffered ? 'miss'
        : result.handoffOffered ? 'handoff' : result.appointmentSlot ? 'review' : 'answered',
      elapsedMs: Date.now() - started,
    }))
  }
  return result
}
