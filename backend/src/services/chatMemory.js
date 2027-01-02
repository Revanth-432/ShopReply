import { createHash } from 'node:crypto'
import { mixedQuestion, mixedReply } from './mixedChat.js'
import { localizedEstimate } from './estimateLanguage.js'
import { quantityQuery } from './priceTables.js'
import { priceSubject } from './businessFacts.js'
import ChatMemory from '../models/ChatMemory.js'
import { catalogueChat, catalogueReply, customerItems } from './catalogueChat.js'
import { formatCataloguePrice, resolveCatalogueBudget } from './catalogue.js'
import { noKnowledgeAnswer } from './knowledgeSearch.js'
import { localConversationIntent, clarification } from './previewReasoning.js'

const lifetime = 30 * 60 * 1000
const maxReferences = 50
const ordinals = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth']
const price = /^(?:how much(?: (?:is|for) (?:it|this|that|this one|that one)| does (?:it|that|this) cost)?|(?:what is |what s )?(?:(?:its|the|your) )?(?:price|cost|rate)(?: of (?:it|this|that))?|what does it cost)$/
const details = /^(?:more|details|more details|tell me more(?: about (?:it|that|this))?|it|that|(?:tell me|more) about (?:it|that)|what (?:is|s) included|what does it include|what is it|describe it|show it again)$/
const timeUnits = /\b(?:minutes?|mins?|hours?|hrs?|days?|weeks?)\b|\d\s*(?:min|h)\b/i
const duration = /^(?:how long(?: (?:does|will) (?:it|that|this) (?:take|last))?|duration|how much time(?: does it take)?)$/
const booking = /^(?:(?:can|could|may) (?:i|we) |i (?:want to|would like to|d like to) )?(?:book|schedule|reserve) (?:it|this|that|that one|this one)(?: for me)?(?: tomorrow)?$/
const availability = /^(?:is (?:it|that|this) (?:available|in stock)|do (?:you|u) have it in stock)$/
const budgetOnly = /^(?:is it |is that |anything |any |show me |ones |only |options |what |which ones )*(?:under|below|less than|up to|within|at most|max|budget) (?:rs |inr )?[\d ]+(?: rupees)?$/
const choose = 'Which item do you mean? Tell me its name or pick a number from the list.'
const noItem = 'Which product or service do you mean? You can ask to see the catalogue.'
const withdrawn = 'That item is no longer in the customer catalogue. Ask for the latest list.'

function topicFor(text) {
  if (/\b(?:open|opening|hours|closed|close|timings)\b/.test(text)) return 'hours'
  if (/\b(?:pay|payments?|upi|cash|cards?)\b/.test(text)) return 'payments'
  if (/\b(?:delivery|deliver|shipping)\b/.test(text)) return 'delivery'
  if (/\b(?:parking|park my car)\b/.test(text)) return 'parking'
}

// For a service mentioned only in a PDF/FAQ, keep a short label only if
// it occurs verbatim in the shop's answer. Never keep a raw question as context.
function namedSubject(text, answer) {
  const priced = priceSubject(text)
  if (priced && priced.length <= 80 && !/^(it|this|that|them)$/.test(priced) &&
      answer.toLowerCase().includes(priced)) return priced
  const match = /^(?:do (?:you|u) (?:offer|sell|have|provide)|tell me about|what is the price of|how much is) (?:a |an |the )?([a-z]+(?: [a-z]+){0,4})$/.exec(text)
  if (!match || match[1].length > 64 || match[1].length < 3) return null
  const subject = match[1]
  if (/^(?:it|this|that|them|any|everything|services|products)$/.test(subject)) return null
  return new RegExp('\\b' + subject + '\\b', 'i').exec(answer)?.[0] || null
}

function policyFollowUp(topic, text) {
  if (topic === 'hours' && /^(?:mon|tues|wednes|thurs|fri|satur|sun)days?$/.test(text)) {
    return 'Are you open on ' + text.replace(/s$/, '') + '?'
  }
  if (topic === 'payments' && /^(?:upi|cash|(?:debit |credit )?cards?|paypal|bank transfer)$/.test(text)) {
    return 'Do you accept ' + text + '?'
  }
  if (topic === 'parking' || topic === 'delivery') {
    if (/^(?:is (?:it|that) free|free)$/.test(text) || price.test(text)) return 'Is ' + topic + ' free?'
    if (topic === 'parking' && /^where (?:is|s) (?:it|that)$/.test(text)) return 'Where is the parking?'
    if (topic === 'delivery' && duration.test(text)) return 'How long does delivery take?'
  }
}

function position(text, count) {
  const match = /^(?:(?:tell me (?:more )?about|show me|i want|i like|i ll take|more about|details (?:of|for)|how much (?:is|for)|price of) )?(?:the )?(?:(?:number|option|item|no) )?(\d{1,3}(?:st|nd|rd|th)?|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last)(?: one| item| option| service| product)?$/.exec(text)
  if (!match) return null
  const value = match[1]
  if (value === 'last') return count - 1
  return /^\d/.test(value) ? parseInt(value, 10) - 1 : ordinals.indexOf(value)
}

function listContext(rows) {
  return { truncated: rows.length > maxReferences, items: rows.slice(0, maxReferences).map(item => item._id), selected: rows.length === 1 ? rows[0]._id : null }
}

// Each opened widget/preview sends its own random key. No answer text, history,
// price, owner draft or visitor contact data from the client is trusted as evidence.
export async function answerWithMemory(options) {
  const { question, language } = mixedQuestion(options.question)
  const result = await answerTurn({ ...options, question })
  if (options.trace?.retrieval === 'calculation' && result.answer && language) {
    return { ...result, answer:localizedEstimate(result.answer,language) }
  }
  return mixedReply(result, language, question)
}

async function answerTurn({ shop, scope, chatId, question, knowledge, catalogue, exact, calculate, trace }) {
  const privateAgent = scope.startsWith('agent:')
  const key = typeof chatId === 'string' && /^[a-f0-9]{32}$/.test(chatId)
    ? createHash('sha256').update(JSON.stringify([String(shop._id), scope, chatId])).digest('hex') : null
  const memory = key && await ChatMemory.findOne({ _id: key, expiresAt: { $gt: new Date() } }).lean()

  async function finish(reply, next) {
    if (key && next) {
      await ChatMemory.updateOne({ _id: key }, { $set: {
        truncated: Boolean(next.truncated), subject: next.subject || null,
        items: next.items || [], selected: next.selected || null, topic: next.topic || null,
        references: next.references || [], focus: next.focus ?? null,
        purpose:next.purpose || null, ceiling:next.ceiling ?? null, exclusive:Boolean(next.exclusive),
        totalBudget:Boolean(next.totalBudget), indirect:Boolean(next.indirect),
        expiresAt: new Date(Date.now() + lifetime),
      } }, { upsert: true })
    } else if (memory) await ChatMemory.deleteOne({ _id: key })
    return reply
  }
  function list(rows, title) {
    return finish(catalogueReply(rows, title), listContext(rows))
  }

  const text = question.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    .replace(/^(?:and |what about |how about |please |can you |could you |pls )+/, '')
    .replace(/ (?:please|pls|plz)$/, '')
  if (exact) {
    const topic = topicFor(text)
    const subject = !topic && namedSubject(text, exact)
    return finish({ answer: exact }, topic ? { topic } : subject ? { subject } : null)
  }
  if (calculate) {
    const calculated = await calculate(question, memory)
    if (calculated) {
      trace.retrieval = 'calculation'
      const { context, partial, ...reply } = calculated
      if (partial) trace.partial = true
      return finish(reply, context || (reply.unanswered ? null : memory))
    }
    if (localConversationIntent(question) === 'clarify') return finish({ answer: clarification() }, memory)
  }
  const amount = quantityQuery(question)
  if (amount) {
    const name = amount.name || memory?.subject
    if (!name) return finish({ answer: 'Which item should I calculate the price for?' }, memory)
    const query = amount.name ? question : amount.quantity + ' ' + amount.per + ' of ' + name + ' price'
    // Resolve an implicit item against current rates so later corrections
    // keep the verified unit and item, without retaining a stale price.
    if (!amount.name && calculate) {
      const quote = await calculate(query)
      if (quote?.context) {
        trace.retrieval = 'calculation'
        return finish({ answer:quote.answer }, quote.context)
      }
    }
    const answer = await knowledge(query)
    const verified = answer && answer !== noKnowledgeAnswer && name.length <= 64 && answer.toLowerCase().includes(name)
    return finish({ answer: answer || noKnowledgeAnswer }, verified ? { subject:name } : null)
  }
  const ids = memory?.items || []
  if (scope.startsWith('widget:') && shop.appointmentRequestsEnabled && /^can i book an appointment(?: tomorrow)?$/.test(text)) {
    return finish({
      answer: 'Choose “Request an appointment” to select a date and time. The shop will need to confirm your request.',
      appointmentPrompt: true,
    })
  }
  if (text === 'what was the previous service' && memory?.selected) {
    const [item] = await customerItems(shop._id, 'service', [memory.selected], privateAgent)
    return item ? list([item], 'Previous service') : finish({ answer: withdrawn })
  }
  const policy = policyFollowUp(memory?.topic, text)
  if (policy) {
    const answer = await knowledge(policy)
    return finish({ answer: answer || noKnowledgeAnswer }, memory)
  }

  const index = position(text, ids.length)
  const askPrice = price.test(text)
  const askDuration = duration.test(text)
  const cheaper = /^(?:anything cheaper|any cheaper (?:ones|options)|cheaper(?: options)?|show me cheaper (?:ones|options))$/.test(text)
  const compare = /^(?:which (?:one )?is (?:the )?(?:cheapest|cheaper|least expensive)|cheapest(?: one)?)$/.test(text)
  const budget = ids.length && budgetOnly.test(text) && resolveCatalogueBudget(question, null)
  const repeat = /^(?:show (?:me )?(?:them|the list)(?: again)?|how much are they|their prices|list again)$/.test(text)
  const book = booking.test(text)
  const checkAvailability = availability.test(text)
  const followUp = book || checkAvailability || askPrice || askDuration || cheaper || index !== null || details.test(text) || compare || repeat || budget

  if (memory?.subject && (askPrice || details.test(text) || askDuration)) {
    const subject = memory.subject
    const query = askPrice ? 'How much is ' + subject + '?' :
      askDuration ? 'How long does ' + subject + ' take?' : 'Tell me about ' + subject
    const answer = await knowledge(query)
    if (!answer || answer === noKnowledgeAnswer || !answer.toLowerCase().includes(subject.toLowerCase()) ||
        (askDuration && !timeUnits.test(answer))) {
      return finish({ answer: noKnowledgeAnswer, handoffQuestion: askDuration ? 'How long does ' + subject + ' take?' : query }, memory)
    }
    return finish({ answer }, memory)
  }

  if (followUp && ids.length) {
    if (memory.truncated && (compare || repeat || budget || /\blast\b/.test(text))) {
      return finish({ answer: 'That list is long. Please narrow it down by name or ask for a specific service or product.' }, memory)
    }
    // Recheck publication and prices on every turn. Preserve original positions
    // even if prices changed or an earlier item was removed.
    const live = await customerItems(shop._id, null, ids, privateAgent)
    const byId = new Map(live.map(item => [String(item._id), item]))
    if (!live.length) return finish({ answer: withdrawn })
    if (repeat) return list(ids.map(id => byId.get(String(id))).filter(Boolean), 'Your previous list')
    if (compare) {
      const cheapest = live.filter(item => item.pricePaise === live[0].pricePaise)
      return finish(catalogueReply(cheapest, 'Lowest price on your list'), { items: ids, selected: cheapest.length === 1 ? cheapest[0]._id : null })
    }
    if (budget) {
      const cap = Math.round(budget.amount * 100)
      const candidates = /^is (?:it|that) /.test(text) && memory.selected
        ? live.filter(item => String(item._id) === String(memory.selected)) : live
      const matches = candidates.filter(item => budget.comparison === 'under' ? item.pricePaise < cap : item.pricePaise <= cap)
      return matches.length ? list(matches, 'Within your budget') : finish({ answer: 'None of those items fit that budget.' }, memory)
    }
    if (index !== null && !ids[index]) return finish({ answer: 'Please choose a number from 1 to ' + ids.length + ' or give the item name.' }, memory)
    const target = index === null ? memory.selected : ids[index]
    if (!target) return finish({ answer: choose }, memory)
    const item = byId.get(String(target))
    if (!item) return finish({ answer: withdrawn }, { ...memory, selected: null })
    const focus = { ...memory, selected: item._id }
    if (book || checkAvailability) {
      const canRequest = item.type === 'service' && shop.appointmentRequestsEnabled &&
        (!shop.availabilityEnabled || shop.availabilityServiceName === item.name)
      if (book && canRequest && scope.startsWith('widget:')) {
        return finish({
          answer: 'To request ' + item.name + ', choose “Request an appointment” below. The shop will need to confirm it.',
          requestedService: item.name,
        }, focus)
      }
      const handoffQuestion = book ? 'Can I book ' + item.name + '?' : 'Is ' + item.name + ' available?'
      return finish({ answer: noKnowledgeAnswer, handoffQuestion }, focus)
    }
    if (cheaper) {
      const options = (await customerItems(shop._id, item.type, undefined, privateAgent)).filter(other => other.pricePaise < item.pricePaise)
      return options.length ? list(options, 'Less than ' + item.name)
        : finish({ answer: 'I couldn’t find a lower-priced ' + item.type + ' than ' + item.name + '.' }, focus)
    }
    if (askPrice) return finish({ answer: item.name + ' costs ' + formatCataloguePrice(item.pricePaise) + '.' }, focus)
    if (askDuration && !timeUnits.test(item.description)) {
      return finish({ answer: noKnowledgeAnswer, handoffQuestion: 'How long does ' + item.name + ' take?' }, focus)
    }
    return finish(catalogueReply([item], 'Item details'), focus)
  }

  const match = catalogue ? await catalogue(question) : await catalogueChat(shop._id, question)
  if (match?.results) {
    // A partial catalogue name must not shadow a complete published rate
    // for a different item (for example a course and its workbook).
    const subject = calculate && priceSubject(question)
    if (subject && !match.results.some(row => row.name.toLowerCase() === subject)) {
      const fact = await knowledge(question)
      if (fact && fact !== noKnowledgeAnswer) return finish({ answer: fact }, subject.length <= 64 ? { subject } : null)
    }
    return list(match.results, match.title)
  }
  if (match) return finish(match)
  if (key && followUp && !memory) return { answer: noItem }
  const answer = await knowledge(question)
  if (trace?.references?.length) {
    return finish({ answer }, { references: trace.references, focus: trace.focus })
  }
  const topic = topicFor(text)
  const smallTalk = /^(?:thanks|thank you|thanks a lot|ok|okay|great|cool|thank you so much)$/.test(text)
  if (smallTalk) return finish({ answer: answer || 'You’re welcome!' }, memory)
  const subject = !topic && answer && answer !== noKnowledgeAnswer && namedSubject(text, answer)
  const next = topic && answer && answer !== noKnowledgeAnswer ? { topic, selected: memory?.selected } : subject ? { subject } : null
  return finish({ answer: answer || noKnowledgeAnswer }, next)
}
