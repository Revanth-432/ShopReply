import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { fork } from 'node:child_process'
import { PassageVector } from './localSearch.js'

const revision = '761b726dd34fb83930e26aab4e9ac3899aa1fa78'
const directory = new URL('../../.tmp/e5-' + revision + '/', import.meta.url)
const weights = new URL('model_quantized.onnx', directory)
let worker
let sequence = 0
const pending = new Map()
export function multilingualInstalled() {
  return existsSync(weights) && existsSync(new URL('tokenizer_config.json', directory))
}

// Tokenizer initialization can take seconds. Keep it off the Express event loop
// and let the first request use lexical evidence while the worker warms up.
function embed(text) {
  if (pending.size >= 8) throw Error('Embedding queue busy')
  if (!worker) {
    // Isolate the native ONNX session from the main process's MiniLM runtime.
    worker = fork(new URL('./embeddingWorker.js', import.meta.url), [directory.href], {
      execArgv: [], serialization: 'advanced', stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      env: { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, TEMP: process.env.TEMP },
    })
    worker.unref()
    worker.on('error', () => { /* exit handler rejects pending work without logging input */ })
    worker.on('exit', () => {
      worker = null
      for (const request of pending.values()) request.reject(Error('Embedding worker exited'))
      pending.clear()
    })
    worker.on('message', ({ id, vector }) => {
      const request = pending.get(id)
      pending.delete(id)
      if (vector) request.resolve(vector)
      else request.reject(Error('Embedding failed'))
      if (!pending.size) worker.channel?.unref()
    })
  }
  const id = ++sequence
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    worker.channel?.ref()
    worker.send({ id, text })
  })
}

export async function multilingualRank(query, rows, { shopId, visibility, deadline, trace, prewarm=false }) {
  if (!rows.length || !multilingualInstalled() || process.env.SHOPREPLY_MULTILINGUAL === 'false') return []
  const key = text => createHash('sha256').update(JSON.stringify([revision, shopId, visibility, text])).digest('hex')
  const ids = rows.map(row => key(row.text))
  const cache = new Map()
  if (shopId) {
    const records = await PassageVector.find({ _id: { $in: ids }, shopId, visibility }).select('vector').maxTimeMS(500)
    for (const row of records) if (row.vector.length === 384 * 4) cache.set(row.id, new Float32Array(Uint8Array.from(row.vector).buffer))
  }
  trace.multilingualHits = cache.size
  const question = prewarm ? null : await embed('query: ' + query)
  const writes = []
  const ranked = []
  for (const [i, row] of rows.entries()) {
    if (Date.now() >= deadline) break
    const id = ids[i]
    let vector = cache.get(id)
    if (!vector) {
      vector = await embed('passage: ' + row.text)
      cache.set(id, vector)
      if (shopId) writes.push({ updateOne: { filter: { _id: id, shopId, visibility }, upsert: true,
        update: { $set: { vector: Buffer.from(vector.buffer), expiresAt: new Date(Date.now() + 30 * 86400000) } } } })
    }
    if (prewarm) continue
    const score = question.reduce((sum, value, j) => sum + value * vector[j], 0)
    ranked.push({ row, score })
  }
  if (writes.length) await PassageVector.bulkWrite(writes, { ordered: false }).catch(() => { trace.storage = 'write_failed' })
  if (prewarm && trace.multilingualHits) {
    await PassageVector.updateMany({shopId,visibility,_id:{$in:ids}},
      {$set:{expiresAt:new Date(Date.now()+30*86400000)}})
  }
  trace.reranked = ranked.length > 0
  return ranked.sort((a, b) => b.score - a.score)
}

// Fuse ranks, not raw cosine and term scores. Preserve the strongest result
// per subquery and require a meaningful semantic margin for novel candidates.
export async function hybridEvidence(lexical, pool, query, scope) {
  if (!pool.length || scope.deadline <= Date.now()) return lexical
  const candidates = [...new Set([...lexical, ...pool])].slice(0, 48)
  const deadline = Math.min(scope.deadline, Date.now() + (lexical.length ? 550 : 1200))
  let timer
  const semantic = await Promise.race([
    multilingualRank(query, candidates, { ...scope, deadline }).catch(() => {
      scope.trace.multilingualUnavailable = true
      return []
    }),
    new Promise(resolve => { timer = setTimeout(() => resolve([]), Math.max(1, deadline - Date.now())) }),
  ]).finally(() => clearTimeout(timer))
  if (!semantic.length) return lexical
  if (semantic.length === candidates.length) scope.onRanking?.(semantic)
  const scores = new Map(lexical.map((row, i) => [row, 1 / (12 + i)]))
  const top = semantic[0].score
  for (const [i, { row, score }] of semantic.entries()) {
    const floor = /[\p{Script=Telugu}\p{Script=Devanagari}]/u.test(query) ? 0.78 : 0.81
    if (!scores.has(row) && (score < floor || score < top - 0.045 || i >= 3)) continue
    scores.set(row, (scores.get(row) || 0) + 1 / (12 + i))
  }
  return [...scores.keys()].sort((a, b) => scores.get(b) - scores.get(a)).slice(0, 8)
}
