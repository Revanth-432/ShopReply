// Run locally from the backend. Never pass an API key on the command line.
import { randomBytes } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import dotenv from 'dotenv'
import { emailConfiguration } from '../src/services/conversationEmail.js'

async function readKey() {
  if (!process.stdin.isTTY) throw Error('Use an interactive terminal.')
  const silent = new Writable({ write(_chunk, _encoding, done) { done() } })
  const terminal = createInterface({ input: process.stdin, output: silent, terminal: true, historySize: 0 })
  try {
    process.stdout.write('Paste a Resend sending key (hidden), then press Enter: ')
    const key = (await terminal.question('')).trim()
    if (!/^re_[A-Za-z0-9_-]{10,}$/.test(key)) throw Error('Invalid Resend key format. No changes made.')
    return key
  } finally {
    terminal.close()
    process.stdout.write('\n')
  }
}

async function setup() {
  const file = new URL('../.env', import.meta.url)
  const source = await readFile(file, 'utf8')
  const current = dotenv.parse(source)
  const changes = {}
  if (!current.SHOPREPLY_PUBLIC_URL) changes.SHOPREPLY_PUBLIC_URL = 'http://127.0.0.1:5173'
  if (!current.SHOPREPLY_EMAIL_SECRET) changes.SHOPREPLY_EMAIL_SECRET = randomBytes(32).toString('hex')
  if (!current.SHOPREPLY_EMAIL_FROM) changes.SHOPREPLY_EMAIL_FROM = 'onboarding@resend.dev'
  if (!current.RESEND_API_KEY) changes.RESEND_API_KEY = await readKey()

  const config = emailConfiguration({ ...current, ...changes })
  if (!config.ready) throw Error('No changes made. Check these settings in backend/.env: ' + config.missing.join(', '))
  if (Object.keys(changes).length) {
    const newline = source.includes('\r\n') ? '\r\n' : '\n'
    let result = source
    for (const [name, value] of Object.entries(changes)) {
      const blank = new RegExp('^[ \\t]*(?:export[ \\t]+)?' + name + '[ \\t]*=[ \\t]*(?:""|\'\')?[ \\t]*(?:#.*)?$', 'm')
      const line = name + '=' + value
      result = blank.test(result) ? result.replace(blank, line) : result + newline + line + newline
    }
    const parsed = dotenv.parse(result)
    if (Object.entries({ ...current, ...changes }).some(([name, value]) => parsed[name] !== value)) {
      throw Error('Check for duplicate settings in backend/.env. No changes made.')
    }
    await writeFile(file, result, { mode: 0o600 })
  }
  console.log('Email settings present. Restart the backend and refresh the widget. No email was sent.')
  if (config.testSender) console.log('Resend test sender: use the email address of your Resend account.')
  if (config.local) console.log('Open verification links on this computer while the frontend is running.')
}

setup().catch(error => {
  console.error(error.code ? 'Could not update backend/.env. Check file permissions and try again.' : error.message)
  process.exitCode = 1
})
