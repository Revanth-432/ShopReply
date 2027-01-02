import { readFile, writeFile } from 'node:fs/promises'
import { shops, conversations, challenges } from './cases.js'

const dir = new URL('../../.tmp/phase10/',import.meta.url)
const name = process.argv[2] || 'live'
if (!['baseline','offline','live','dev','retest','stress'].includes(name)) throw Error('Unknown run')
const threadsFor = name === 'stress' ? challenges : conversations
const rows = (await readFile(new URL(name+'.jsonl',dir),'utf8')).trim().split('\n').map(JSON.parse)
const seen = new Set()
const surfaces = ['agent','widget']
for (const r of rows) {
  const shop = shops.find(s=>s.sector===r.sector)
  const [category,question,expected,grade] = threadsFor(shop)[r.thread-1][r.turn-1]
  const key = [r.sector,r.surface,r.thread,r.turn].join('|')
  if(!surfaces.includes(r.surface) || seen.has(key) || category!==r.category || question!==r.question || expected!==r.expected)
    throw Error('Unexpected or repeated test case')
  seen.add(key)
  // Use the same rubric for the baseline even when the two clients word their fallback differently.
  r.pass = !r.leak && Boolean(grade(r.answer,r.offer))
  r.route = r.calls ? 'Gemini attempted' : r.blocked ? 'Provider blocked' : 'Local'
  r.result = r.leak ? 'Visibility failure' : r.pass ? 'Pass' : r.http.includes(429) ? 'Quota error' :
    r.timeout ? 'Timeout' : r.providerFailed ? 'Provider failure' : 'Answer mismatch'
}
const cohort = ['baseline','dev'].includes(name) ? shops.slice(0,2) : shops
if (seen.size!==2*cohort.flatMap(threadsFor).flat().length) throw Error('Missing cases')
const rate = group => {
  const n = group.filter(r=>r.pass).length
  return group.length ? n+'/'+group.length+' ('+(100*n/group.length).toFixed(2)+'%)' : '—'
}
const report = ['| Group | Private agent | Public widget | All turns |','| --- | ---: | ---: | ---: |']
const line = (k,group) => report.push('| '+[k,...surfaces.map(surface=>rate(group.filter(r=>r.surface===surface))),rate(group)].join(' | ')+' |')
line('Overall',rows)
line('First ten',rows.filter(r=>!r.holdout))
line('Final five',rows.filter(r=>r.holdout))
line('Follow-ups',rows.filter(r=>['Correction','Follow-up','Reference','Selection','Increment','Switch'].includes(r.category)))
line('Multilingual',rows.filter(r=>['Hindi','Telugu','Roman Telugu','Hinglish'].includes(r.category)))
line('Completed HTTP attempts',rows.filter(r=>r.calls && r.http.length===r.calls && r.http.every(x=>x===200) && !r.providerFailed))
line('Policy with Gemini attempted',rows.filter(r=>r.category==='Policy'&&r.calls))
for(const field of ['sector','category','route']) {
  for(const [k,group] of Object.entries(Object.groupBy(rows,r=>r[field]))) line(k,group)
}
const paired=Object.values(Object.groupBy(rows,r=>[r.sector,r.thread,r.turn].join('-')))
const threads=Object.values(Object.groupBy(rows,r=>[r.sector,r.surface,r.thread].join('-')))
const joint=groups=>groups.filter(group=>group.every(r=>r.pass)).length+'/'+groups.length
report.push('', 'Both surfaces passed on '+joint(paired)+' corresponding turns. '+joint(threads)+' complete conversations passed every turn.',
  'There were '+new Set(rows.map(r=>r.question)).size+' distinct prompt strings. '+rows.filter(r=>r.leak).length+' visibility markers appeared.',
  '', '| Route | HTTP attempts | HTTP 200 | HTTP 429 | HTTP 503 | Timed out turns | Median | p95 |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |')
for(const [k,group] of Object.entries({...Object.groupBy(rows,r=>r.surface),...Object.groupBy(rows,r=>r.route)})) {
  const times=group.map(r=>r.ms).sort((a,b)=>a-b)
  const q=p=>times[Math.ceil(p*times.length)-1]+' ms'
  report.push('| '+[k,group.reduce((n,r)=>n+r.calls,0),...[200,429,503].map(n=>group.flatMap(r=>r.http).filter(s=>s===n).length),
    group.filter(r=>r.timeout).length,q(.5),q(.95)].join(' | ')+' |')
}
const fields=['sector','holdout','surface','thread','turn','category','question','expected','answer','offer','leak','result','route','calls','http','providerFailed','timeout','ms','path']
const cell=value=>{
  const t=String(value??'').replace(/\r?\n/g,' / ')
  return '"'+(/^\s*[=+@-]/.test(t)?"'":'')+t.replaceAll('"','""')+'"'
}
await writeFile(new URL(name+'.csv',dir),'\ufeff'+[fields.join(','),...rows.map(r=>fields.map(k=>cell(r[k])).join(','))].join('\r\n')+'\r\n')
await writeFile(new URL(name+'.md',dir),report.join('\n')+'\n')
console.log(report.join('\n'))
const template = await readFile(new URL('./compare.html',import.meta.url),'utf8')
const data = JSON.stringify(rows).replaceAll('<','\\u003c')
await writeFile(new URL(name+'.html',dir),template.replace('DATA_HERE',()=>data))
await writeFile(new URL(name+'.json',dir),data)
if(process.argv.includes('--compare')) {
  const combined={}
  for (const [file,label] of [
    ['live','First live run · before policy fixes'],
    ['retest','Live retest · throttled'],
    ['offline','Final offline check · model blocked'],
    ['stress','Extra stress cases · model blocked'],
  ]) combined[label]=JSON.parse(await readFile(new URL(file+'.json',dir),'utf8'))
  const embedded=JSON.stringify(combined).replaceAll('<','\\u003c')
  await writeFile(new URL('comparison.html',dir),template.replace('DATA_HERE',()=>embedded))
}
