import { resolve } from 'node:path'
import dotenv from 'dotenv'

// Do not let the app's .env supply live providers to a test, even when
// a single integration suite is run directly with node --test.
const settings = dotenv.config({ path: resolve(import.meta.dirname, '../.env'), processEnv: {} }).parsed || {}
for (const key of ['RESEND_API_KEY', 'SHOPREPLY_EMAIL_SECRET', 'SHOPREPLY_AGENT_GEMINI_API_KEY', 'SEMANTIC_MODEL_API_KEY']) {
  process.env[key] = ''
}
process.env.SHOPREPLY_AGENT_ENABLED = 'false'
process.env.SHOPREPLY_WIDGET_PILOT_ENABLED = 'false'

function endpoint(uri) {
  let url
  try { url = new URL(uri) } catch { throw Error('Invalid MongoDB test or application configuration.') }
  if (!['mongodb:', 'mongodb+srv:'].includes(url.protocol) || !url.hostname || url.hostname.includes(',')) {
    throw Error('Use a single MongoDB host or SRV address for isolated tests.')
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '').replace(/^(localhost|127\.0\.0\.1|\[::1\])$/, 'loopback')
  return { server: host + ':' + (url.port || '27017'), path: url.pathname, host }
}

export function validateTestUri(uri, applicationUris) {
  if (!uri?.trim()) throw Error('Set SHOPREPLY_TEST_MONGODB_URI to a dedicated test instance before running tests.')
  const test = endpoint(uri.trim())
  if (applicationUris.filter(Boolean).some(app => endpoint(app.trim()).server === test.server)) {
    throw Error('Tests require a separate MongoDB server from the application.')
  }
  if (test.path !== '/shopreply_test' && !(test.host === 'loopback' && ['', '/'].includes(test.path))) {
    throw Error('Use /shopreply_test on a dedicated disposable MongoDB instance.')
  }
  return uri.trim()
}

export function testDatabaseUri() {
  return validateTestUri(process.env.SHOPREPLY_TEST_MONGODB_URI ?? settings.SHOPREPLY_TEST_MONGODB_URI,
    [process.env.MONGODB_URI, settings.MONGODB_URI])
}
