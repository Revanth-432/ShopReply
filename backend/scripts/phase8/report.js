import { readFile, writeFile } from 'node:fs/promises'
import { businesses } from './fixtures.js'
import { questions } from './questions.js'

const directory = new URL('../../.tmp/phase8/', import.meta.url)
const name = process.argv[2] || 'all-live'
if (!/^(all|development|focused)-(live|offline)$/.test(name)) throw Error('Unknown evaluation name')
const rows = (await readFile(new URL(name + '.jsonl', directory), 'utf8')).trim().split('\n').map(JSON.parse)
const normalized = s => s.toLowerCase().trim().replace(/\s+/g,' ')
const cases = businesses.filter(s => !name.startsWith('development') || !s.heldOut)
  .flatMap(questions).filter(c => !name.startsWith('focused') || ['Paraphrase','Recommendation'].includes(c.category))
const keys = new Set(cases.flatMap(c => ['agent','widget'].map(surface => [c.id,surface,c.question].join('|'))))
for (const r of rows) {
  if (!keys.delete([r.id,r.surface,r.question].join('|'))) throw Error('Unexpected or repeated case')
}
if (keys.size) throw Error('Incomplete run')
const sum = (a, key) => a.reduce((n,r) => n + Number(r[key]), 0)
const rate = a => a.length ? sum(a,'pass') + '/' + a.length + ' (' + (100 * sum(a,'pass') / a.length).toFixed(2) + '%)' : '—'
const surfaces = ['agent','widget']
const report = [
  '## ' + name,
  '',
  cases.length + ' cases per surface, ' + new Set(cases.map(c => normalized(c.question))).size + ' distinct normalized prompts.',
  '',
  '| Group | Private agent | Public widget | Combined |',
  '| --- | ---: | ---: | ---: |',
]
function line(label, group) {
  const scores = surfaces.map(surface => rate(group.filter(r => r.surface === surface)))
  report.push('| ' + [label, ...scores, rate(group)].join(' | ') + ' |')
}
line('All', rows)
line('Gemini attempted', rows.filter(r => r.calls))
line('No Gemini request', rows.filter(r => !r.calls && r.provider === 'local'))
for (const field of ['sector','category','language']) {
  for (const [label, group] of Object.entries(Object.groupBy(rows, r => r[field]))) line(label,group)
}
const bothCorrect = cases.filter(c => rows.filter(r => r.id === c.id && r.pass).length === 2)
const scripts = rows.filter(r => r.script !== undefined)
report.push('', 'Both surfaces passed on ' + bothCorrect.length + ' of ' + cases.length + ' cases.')
if (scripts.length) report.push('Requested script present on ' + sum(scripts,'script') + ' of ' + scripts.length + ' Hindi and Telugu turns.')
report.push('Visibility checks failed on ' + rows.filter(r => r.error === 'visibility').length + ' turns.',
  '', '| Route | Turns | HTTP attempts | HTTP 200 | HTTP 429 | HTTP 503 | Median | p95 |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |')
for (const [label,group] of Object.entries({ ...Object.groupBy(rows, r => r.surface), local:rows.filter(r => r.provider === 'local'),
  blocked:rows.filter(r => r.provider === 'blocked'), Gemini:rows.filter(r => r.calls) })) {
  if (!group.length) continue
  const status = group.flatMap(r => r.status)
  const times = group.map(r => r.ms).sort((a,b) => a-b)
  const quantile = q => times[Math.ceil(times.length * q)-1] + ' ms'
  report.push('| ' + [label,group.length,sum(group,'calls'),...[200,429,503].map(s => status.filter(n => n === s).length),
    quantile(.5),quantile(.95)].join(' | ') + ' |')
}
report.push('', 'Misses by case and surface', '', rows.filter(r => !r.pass).map(r => r.id + ' ' + r.surface).join(', ') || 'None', '')
const fields = ['id','sector','surface','category','language','question','expected','answer','pass','error','script','provider','calls','status','ms','path','outcome','evidence','reranked','timeout']
const csvCell = value => {
  const text = String(value ?? '').replace(/\r?\n/g, ' / ')
  return '"' + (/^\s*[=+@-]/.test(text) ? "'" : '') + text.replaceAll('"','""') + '"'
}
const records = rows.map(row => fields.map(k => csvCell(row[k])).join(','))
await writeFile(new URL(name + '.csv', directory), '\ufeff' + [fields.join(','), ...records].join('\r\n') + '\r\n')
await writeFile(new URL(name + '.md', directory), report.join('\n'))
console.log(report.join('\n'))

