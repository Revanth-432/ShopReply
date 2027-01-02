import mongoose from 'mongoose'
import { createHash } from 'node:crypto'

// Only aggregate counters. Never persist questions, evidence, credentials or provider messages here.
const schema = new mongoose.Schema({
  _id: String, expiresAt: { type: Date, expires: 0 }, requests: Number, providerCalls: Number,
  answered: Number, partial: Number, misses: Number, failures: Number, capped: Number,
  cached: Number, timeouts: Number, throttled: Number,
  reranked: Number, elapsedMs: Number, evidence: Number, inputTokens: Number, outputTokens: Number,
}, { versionKey: false })
export const ChatUsage = mongoose.models.ChatUsage || mongoose.model('ChatUsage', schema)

const plans = new Map()
const cooling = new Map()
// These calls share one provider configuration in this process. Do not
// retry a long upstream cooldown independently for every visitor.
const providerBackoff = new Map()
export function retrySeconds(error) {
  const data = error?.error ?? error?.cause?.error ?? error?.response?.data?.error
  const details = data?.details ?? error?.errorDetails ?? error?.details
  const wait = Array.isArray(details) && details.find(d=>typeof d?.retryDelay==='string')?.retryDelay
  const seconds=Number(String(wait || error?.response?.headers?.get?.('retry-after') || '').replace(/s$/,''))
  return seconds>0 && Number.isFinite(seconds) ? Math.min(86400,Math.ceil(seconds)) : 60
}
function dailyLimit(surface) {
  const setting = surface === 'widget' ? process.env.SHOPREPLY_WIDGET_DAILY_CALLS : process.env.SHOPREPLY_PREVIEW_DAILY_CALLS
  return /^\d{1,6}$/.test(setting || '') ? Number(setting) : surface === 'widget' ? 100 : 200
}

export async function readChatUsage(shopId) {
  const day = new Date().toISOString().slice(0,10)
  const surfaces = await Promise.all(['agent','widget'].map(async surface => {
    const row = shopId && await ChatUsage.findById([String(shopId),surface,day].join(':')).lean()
    const values = {}
    for (const field of ['requests','answered','partial','misses','failures','capped','cached','timeouts','throttled','providerCalls','inputTokens','outputTokens'])
      values[field] = row?.[field] || 0
    return {surface, ...values, limit:dailyLimit(surface), averageMs:values.requests ? Math.round((row.elapsedMs||0)/values.requests) : null}
  }))
  return {day,surfaces}
}

export function chatUsage(shopId, surface, trace, modelName) {
  const start = Date.now()
  const key = [String(shopId), surface, new Date(start).toISOString().slice(0, 10)].join(':')
  const expiresAt = new Date(start + 31 * 86400000)
  const limit = dailyLimit(surface)
  let calls = 0, inputTokens = 0, outputTokens = 0
  return {
    wrap(model) {
      return {
        // Store only references from a validated answer. A change to the
        // question, model, tenant, channel or any ordered row forces a miss.
        planKey(question,rows) {
          return createHash('sha256').update(JSON.stringify([key,modelName,question,rows])).digest('hex')
        },
        readPlan(id) {
          const entry = plans.get(id)
          if (!limit || !entry || entry.until <= Date.now()) return null
          trace.cacheHit = true
          return { action:'answer', ids:[...entry.ids], missing:null }
        },
        savePlan(id,ids) {
          if (plans.size >= 128) plans.delete(plans.keys().next().value)
          plans.set(id,{ids:[...ids],until:Date.now()+120000})
        },
        withStructuredOutput(schema, options) {
          const runnable = model.withStructuredOutput(schema, options)
          return {
            async invoke(messages, config = {}) {
              if (cooling.get(key)>Date.now() || providerBackoff.get(modelName)>Date.now()) {
                trace.throttled = true
                throw Error('Provider cooling down')
              }
              if (calls >= 3 || !limit) {
                trace.capped = true
                throw Error('Chat budget reached')
              }
              // A duplicate _id may mean another caller created the bucket
              // concurrently. Retry only the conditional increment, never the model.
              const filter = { _id: key, $or: [{ providerCalls: { $lt: limit } }, { providerCalls: { $exists: false } }] }
              try {
                await ChatUsage.updateOne(filter,
                  { $setOnInsert: { expiresAt }, $inc: { providerCalls: 1 } }, { upsert: true, maxTimeMS: 800 })
              } catch (error) {
                if (error.code !== 11000) throw Error('Chat quota unavailable')
                const retry = await ChatUsage.updateOne(filter, { $inc: { providerCalls: 1 } }, { maxTimeMS: 800 })
                if (retry.modifiedCount !== 1) {
                  trace.capped = true
                  throw Error('Chat budget reached')
                }
              }
              config.signal?.throwIfAborted()
              calls++
              trace.providerCalls = calls
              try {
                return await runnable.invoke(messages, { ...config, callbacks: [{
                  handleLLMEnd(result) {
                    const usage = result.generations?.[0]?.[0]?.message?.usage_metadata
                    inputTokens += usage?.input_tokens || 0
                    outputTokens += usage?.output_tokens || 0
                  },
                }] })
              } catch (error) {
                if (Number(error?.status ?? error?.response?.status ?? error?.cause?.status ?? error?.error?.code ?? error?.code) === 429) {
                  if (cooling.size >= 512) cooling.delete(cooling.keys().next().value)
                  const delay=retrySeconds(error)
                  cooling.set(key,Date.now()+delay*1000)
                  if(modelName && delay>60) providerBackoff.set(modelName,Date.now()+delay*1000)
                  trace.retrySeconds=delay
                  trace.throttled = true
                }
                throw error
              }
            },
          }
        },
      }
    },
    async record(result) {
      const failed = result.agentStatus === 'unavailable'
      const miss = result.unanswered || result.answer === 'I don’t have that information yet.' || result.knowledgeGapOffered
      const outcome = trace.capped ? 'capped' : failed ? 'failures' : trace.partial ? 'partial' : miss ? 'misses' : 'answered'
      await ChatUsage.updateOne({ _id: key }, {
        $setOnInsert: { expiresAt },
        $inc: { requests: 1, [outcome]: 1, elapsedMs: Date.now() - start,
          cached:Number(!!trace.cacheHit), timeouts:Number(!!trace.timeout), throttled:Number(!!trace.throttled),
          evidence: trace.evidence || 0, reranked: Number(Boolean(trace.reranked)), inputTokens, outputTokens },
      }, { upsert: true, maxTimeMS: 800 }).catch(() => { trace.metricsUnavailable = true })
    },
  }
}
