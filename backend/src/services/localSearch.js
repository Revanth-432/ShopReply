import { createHash } from 'node:crypto'
import mongoose from 'mongoose'
import { lexicalRank } from './passages.js'

// Mongo stores only derived vectors. Current permissions and answer text are
// always supplied by the live shop snapshot, never by the vector collection.
const schema = new mongoose.Schema({
  _id: String, shopId: mongoose.Schema.Types.ObjectId, visibility: String,
  vector: Buffer, expiresAt: { type: Date, expires: 0 },
}, { versionKey: false })
const PassageVector = mongoose.model('PassageVector', schema)
const version = 'all-MiniLM-L6-v2:clay-0.24.1:v1'
const maxVectors = 1024
const vectors = new Map()
let model
let warned = false

export function clearVectorMemory() { vectors.clear() }

function remember(id, vector) {
  if (vectors.size >= maxVectors) vectors.delete(vectors.keys().next().value)
  vectors.set(id, vector)
}

async function rank(question, candidates, scope) {
  const { shopId, visibility = 'published', trace = {} } = scope
  const persist = mongoose.connection.readyState === 1 && mongoose.isObjectIdOrHexString(shopId)
  const unique = new Map()
  for (const candidate of candidates) {
    const text = candidate.text.slice(0, 600)
    const id = createHash('sha256').update(JSON.stringify([version, shopId, visibility, text])).digest('hex')
    if (!unique.has(id)) unique.set(id, { id, text, answers: new Set() })
    unique.get(id).answers.add(candidate.answer)
  }
  // Search the entire live set for ordinary libraries. For very large shops,
  // bound work by ranking all chunks lexically before vector reranking.
  const ranked = lexicalRank(question, [...unique.values()]).slice(0, 512)
  const pending = []
  for (const { entry } of ranked) {
    entry.vector = vectors.get(entry.id)
    if (!entry.vector) pending.push(entry.id)
  }
  trace.candidates = ranked.length
  if (persist && pending.length) {
    try {
      const saved = await PassageVector.find({ shopId, visibility, _id: { $in: pending } }).select('vector').maxTimeMS(1000)
      for (const row of saved) {
        const data = row.vector
        if (data?.length !== 384 * 4) continue
        const vector = new Float32Array(Uint8Array.from(data).buffer)
        unique.get(row.id).vector = vector
        remember(row.id, vector)
      }
      trace.diskHits = saved.length
    } catch { trace.storage = 'read_failed' }
  }
  model ??= import('@clay-design-system/embeddings').then(({ loadEmbedder }) => loadEmbedder())
  const encoder = await model
  const query = await encoder.embed(question)
  const writes = []
  const scores = new Map()
  const deadline = Date.now() + 4000
  for (const { entry, overlap } of ranked) {
    if (!entry.vector) {
      if (Date.now() > deadline) { trace.incomplete = true; break }
      entry.vector = Float32Array.from(await encoder.embed(entry.text))
      remember(entry.id, entry.vector)
      if (persist) writes.push({ updateOne: {
        filter: { _id: entry.id, shopId, visibility },
        update: { $set: { vector: Buffer.from(entry.vector.buffer), expiresAt: new Date(Date.now() + 30 * 86400000) } },
        upsert: true,
      } })
    }
    const score = query.reduce((sum, x, i) => sum + x * entry.vector[i], 0)
    const hybrid = score + Math.min(0.04, overlap * 0.01)
    for (const answer of entry.answers) scores.set(answer, Math.max(hybrid, scores.get(answer) ?? -1))
  }
  if (writes.length) {
    try { await PassageVector.bulkWrite(writes, { ordered: false }) }
    catch { trace.storage = 'write_failed' }
  }
  if (trace.incomplete) return null
  const [first, second] = [...scores].sort((a,b) => b[1] - a[1])
  if (first[1] < 0.45 || (second && first[1] - second[1] < 0.07)) return null
  return first[0]
}

export async function localSemanticAnswer(question, candidates, scope = {}) {
  if (!candidates.length) return null
  try {
    return await rank(question, candidates, scope)
  } catch {
    model = undefined
    if (!warned) console.warn('Local semantic search unavailable. Text search still works.')
    warned = true
    return null
  }
}
