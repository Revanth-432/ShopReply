import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'

const revision = '761b726dd34fb83930e26aab4e9ac3899aa1fa78'
const dir = new URL('../.tmp/e5-' + revision + '/', import.meta.url)
await mkdir(dir, { recursive: true })
const files = [
  ['onnx/model_quantized.onnx', 'f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193'],
  ['tokenizer.json', '0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39'],
  ['tokenizer_config.json', '059214673d9d6d2ee319411e2ffec8c024b816d5'],
]
for (const [file, digest] of files) {
  const target = new URL(file.split('/').at(-1), dir)
  function valid(data) {
    if (!data) return false
    const hash = digest.length === 40 ? createHash('sha1').update('blob ' + data.length + '\0') : createHash('sha256')
    return hash.update(data).digest('hex') === digest
  }
  if (valid(await readFile(target).catch(() => null))) continue
  const response = await fetch('https://huggingface.co/Xenova/multilingual-e5-small/resolve/' + revision + '/' + file,
    { signal: AbortSignal.timeout(300000) })
  if (!response.ok) throw Error('Model download failed with HTTP ' + response.status)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (!valid(bytes)) throw Error('Model download failed integrity check')
  const temp = new URL(randomUUID(), dir)
  await writeFile(temp, bytes, { flag: 'wx' })
  await rename(temp, target)
  console.log('Installed', file)
}
console.log('Multilingual E5 ready')
