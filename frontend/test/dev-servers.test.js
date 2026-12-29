import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { resolveConfig } from 'vite'

test('dashboard and storefront have separate Vite locks and strict local ports', async () => {
  const { scripts } = JSON.parse(await readFile(new URL('../package.json', import.meta.url)))
  const caches = new Set()
  for (const [command, port] of [['dev', 5173], ['dev:demo', 4174]]) {
    const args = scripts[command].split(' ')
    assert.ok(args.includes('--strictPort'))
    assert.equal(args[args.indexOf('--port') + 1], String(port))
    const config = await resolveConfig({ mode: args[args.indexOf('--mode') + 1] }, 'serve')
    assert.equal(config.server.host, '127.0.0.1')
    caches.add(config.cacheDir)
  }
  assert.equal(caches.size, 2)
})
