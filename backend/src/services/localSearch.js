import { createHash } from 'node:crypto'

// MiniLM and its tokenizer ship in the npm package. No HTTP client, provider
// credentials or vector database are needed, even on the first request.
let model
let warned = false
const vectors = new Map()
const maxVectors = 1024
const maxCandidates = 128
// Tuned for short English questions with this pinned MiniLM model. A close
// second answer is ambiguous even when both scores are individually strong.
const minSimilarity = 0.45
const minLead = 0.07

async function passageVector(encoder, text) {
  // Only cache vectors by exact content. Candidate text and publication state
  // are rebuilt from the current shop on every request. Never cache questions.
  const key = createHash('sha256').update(text).digest('hex')
  if (vectors.has(key)) return vectors.get(key)
  if (vectors.size >= maxVectors) vectors.delete(vectors.keys().next().value)
  const pending = encoder.embed(text)
  vectors.set(key, pending)
  try {
    return await pending
  } catch (error) {
    vectors.delete(key)
    throw error
  }
}

export async function localSemanticAnswer(question, candidates) {
  // Never let truncating a candidate set hide a competing answer.
  if (!candidates.length || candidates.length > maxCandidates) return null
  try {
    model ??= import('@clay-design-system/embeddings').then(({ loadEmbedder }) => loadEmbedder())
    const encoder = await model
    const query = await encoder.embed(question)
    const scores = new Map()
    for (const { text, answer } of candidates) {
      const vector = await passageVector(encoder, text)
      // Both vectors are unit length, so the dot product is cosine similarity.
      const score = query.reduce((sum, x, i) => sum + x * vector[i], 0)
      scores.set(answer, Math.max(score, scores.get(answer) ?? -1))
    }
    const [first, second] = [...scores].sort((a, b) => b[1] - a[1])
    if (first[1] < minSimilarity || (second && first[1] - second[1] < minLead)) return null
    return first[0]
  } catch {
    if (!warned) console.warn('Local semantic search unavailable. Check backend dependencies and restart. Text search still works.')
    warned = true
    return null
  }
}
