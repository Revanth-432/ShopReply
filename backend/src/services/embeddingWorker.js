import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const directory = new URL(process.argv[2])
const weights = new URL('model_quantized.onnx', directory)

async function load() {
  const [{ default: ort }, { Tokenizer }] = await Promise.all([import('onnxruntime-node'), import('@huggingface/tokenizers')])
  const json = async name => JSON.parse(await readFile(new URL(name, directory), 'utf8'))
  const tokenizer = new Tokenizer(await json('tokenizer.json'), await json('tokenizer_config.json'))
  const session = await ort.InferenceSession.create(fileURLToPath(weights), { intraOpNumThreads: 2, interOpNumThreads: 1 })
  return async text => {
    const { ids } = tokenizer.encode(text)
    if (ids.length > 192) ids.splice(191, ids.length - 192)
    const tensor = values => new ort.Tensor('int64', BigInt64Array.from(values, BigInt), [1, ids.length])
    const { last_hidden_state: output } = await session.run({
      input_ids: tensor(ids), attention_mask: tensor(ids.map(() => 1)), token_type_ids: tensor(ids.map(() => 0)),
    })
    const vector = new Float32Array(384)
    // Single unpadded sequence. L2 normalization removes the common mean divisor.
    for (const [i, value] of output.data.entries()) vector[i % 384] += value
    const norm = Math.hypot(...vector)
    if (!Number.isFinite(norm) || !norm) throw Error('Invalid vector')
    return vector.map(value => value / norm)
  }
}

const embed = await load()
process.on('disconnect', () => process.exit(0))
process.on('message', async ({ id, text }) => {
  try {
    const vector = await embed(text)
    process.send({ id, vector })
  } catch {
    process.send({ id })
  }
})
