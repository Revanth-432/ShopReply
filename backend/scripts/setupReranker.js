import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'

const revision = 'a09144355adeed5f58c8ed011d209bf8ee5a1fec'
const dir = new URL('../.tmp/reranker-' + revision + '/', import.meta.url)
await mkdir(dir, { recursive: true })
const files = [
  ['onnx/model_quantized.onnx', 'e9d8ebf845c413e981c175bfe49a3bfa9b3dcce2a3ba54875ee5df5a58639fbe'],
  ['tokenizer.json', '688882a79f44442ddc1f60d70334a7ff5df0fb47'],
  ['tokenizer_config.json', '75305659f7795d4549f0e23688b52fa20a32f925'],
]
for (const [file, digest] of files) {
  const target = new URL(file.split('/').at(-1), dir)
  function valid(data) {
    if (!data) return false
    const hash = digest.length === 40 ? createHash('sha1').update('blob ' + data.length + '\0') : createHash('sha256')
    return hash.update(data).digest('hex') === digest
  }
  if (valid(await readFile(target).catch(() => null))) continue
  const response = await fetch('https://huggingface.co/Xenova/ms-marco-MiniLM-L-6-v2/resolve/' + revision + '/' + file,
    { signal: AbortSignal.timeout(300000) })
  if (!response.ok) throw Error('Model download failed with HTTP ' + response.status)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (!valid(bytes)) throw Error('Model download failed integrity check')
  const temp = new URL(randomUUID(), dir)
  await writeFile(temp, bytes, { flag: 'wx' })
  await rename(temp, target)
  console.log('Installed', file)
}
console.log('Local reranker ready')
