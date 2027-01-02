import { seedLegacyOwner } from './ownerFixture.js'
import mongoose from 'mongoose'
import { testDatabaseUri } from './database.js'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:net'
import { readFile } from 'node:fs/promises'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { after, test } from 'node:test'

const backendRoot = resolve(import.meta.dirname, '..')

let devServer

after(async () => {
  if (!devServer || devServer.exitCode !== null) return
  devServer.kill()
  await Promise.race([once(devServer, 'exit'), new Promise((resolveWait) => setTimeout(resolveWait, 3000))])
})

async function reserveLocalPort() {
  const server = createServer()
  await new Promise((resolveListen, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolveListen)
  })
  const { port } = server.address()
  await new Promise((resolveClose, reject) => server.close((error) => error ? reject(error) : resolveClose()))
  return port
}

async function waitForDatabaseReady(baseUrl, child) {
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('The development server exited before it connected to the isolated test database.')
    try {
      const response = await fetch(`${baseUrl}/api/health`)
      const health = await response.json()
      if (health.database === 'connected') return
    } catch {}
    await new Promise((resolveWait) => setTimeout(resolveWait, 250))
  }
  throw new Error('The development server did not connect to the isolated test database.')
}

test('PDF upload succeeds through an authenticated HTTP route under the npm dev watch runtime', async () => {
  const configuredUri = testDatabaseUri()
  const databaseName = `sr_pdf_watch_${Date.now()}`
  const isolatedUri = new URL(configuredUri)
  isolatedUri.pathname = `/${databaseName}`
  const port = await reserveLocalPort()
  const baseUrl = `http://127.0.0.1:${port}`
  devServer = spawn(process.execPath, ['--watch', 'src/server.js'], {
    cwd: backendRoot,
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: String(port),
      MONGODB_URI: isolatedUri.toString(),
      SESSION_SECRET: randomBytes(48).toString('hex'),
      SEMANTIC_MODEL_API_KEY: '',
    },
    stdio: 'ignore',
  })
  await waitForDatabaseReady(baseUrl, devServer)

  const cookies = new Map()
  const saveCookies = (response) => {
    for (const setCookie of response.headers.getSetCookie()) {
      const [pair] = setCookie.split(';')
      const index = pair.indexOf('=')
      if (index > 0) cookies.set(pair.slice(0, index), pair.slice(index + 1))
    }
  }
  const cookieHeader = () => [...cookies].map(([name, value]) => `${name}=${value}`).join('; ')

  const csrfResponse = await fetch(`${baseUrl}/api/auth/csrf`)
  saveCookies(csrfResponse)
  const { csrfToken } = await csrfResponse.json()
  const credentials = { email: `pdf-watch-${Date.now()}@test.invalid`, password: randomBytes(18).toString('base64url') }
  const fixture = await mongoose.createConnection(isolatedUri.toString()).asPromise()
  try { await seedLegacyOwner(fixture, credentials) } finally { await fixture.close() }
  const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(), 'X-CSRF-Token': csrfToken },
    body: JSON.stringify(credentials),
  })
  saveCookies(loginResponse)
  assert.equal(loginResponse.status, 200)

  const pdf = await readFile(resolve(backendRoot, 'test/fixtures/shopreply-sample-salon-menu.pdf'))
  const uploadResponse = await fetch(`${baseUrl}/api/knowledge-sources/upload-pdf`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/pdf',
      'X-File-Name': 'representative-menu.pdf',
      Cookie: cookieHeader(),
      'X-CSRF-Token': csrfToken,
    },
    body: pdf,
  })
  const payload = await uploadResponse.json()
  assert.equal(uploadResponse.status, 201, payload.error)
  assert.match(payload.source.content, /Fringe trim/u)
  assert.match(payload.source.content, /₹149/u)
  assert.equal(payload.source.published, false)
  assert.equal(payload.source.publishedContent, '')
})
