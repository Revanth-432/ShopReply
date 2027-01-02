import { readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const phase12=process.argv.includes('--phase12')
const dir=new URL(phase12?'../../.tmp/phase12/':'../../.tmp/phase11/',import.meta.url)
const file=name=>new URL(name,dir)
const labels={
  live:'PDF conversations · Gemini enabled',
  policies:'Policy retest · Gemini blocked',
  'retail-recheck':'Customer questions · retest, local',
  'offline-recheck':'PDF conversations · retest, local',
  retail:'Customer questions · first run, local',
  offline:'PDF conversations · first run, local',
}
const args=process.argv.slice(2).filter(x=>x!=='--phase12')
const data={}
const by=(rows,fn)=>Object.values(Object.groupBy(rows,fn))
const cell=value=>{
  const text=String(value??'').replace(/\r?\n/g,' / ')
  return '"'+(/^\s*[=+@-]/.test(text)?"'":'')+text.replaceAll('"','""')+'"'
}
const pct=(pass,total)=>total ? pass+'/'+total+' ('+(100*pass/total).toFixed(2)+'%)' : '—'
const quantile=(ms,p)=>ms.length ? ms.toSorted((a,b)=>a-b)[Math.ceil(ms.length*p)-1]+' ms' : '—'
const score=rows=>pct(rows.filter(r=>r.pass).length,rows.length)
const joint=groups=>pct(groups.filter(g=>g.every(x=>x.pass)).length,groups.length)
const columns=['sector','holdout','surface','thread','turn','category','question','expected','answer','offer','leak','cited','review','result','route','calls','http','providerMs','blocked','throttled','providerFailed','timeout','ms','path','evidence','rewritten']

const defaults=phase12?['live','retail','policies']:['live','retail-recheck','policies','offline']
for(const name of args.length ? args : defaults){
  assert.ok(Object.hasOwn(labels,name))
  const retail=name.startsWith('retail')
  const rows=(await readFile(file(name+'.jsonl'),'utf8')).trim().split('\n').map(JSON.parse)
  const policies=name==='policies'
  const expected=phase12?(retail?3072:policies?72:3360):(retail?2040:policies?48:2976)
  assert.equal(rows.length,2*expected,'Incomplete browser run '+name)
  for(const r of rows){
    if(retail){
      assert.ok(!r.calls && !r.question && !r.answer && !r.expected)
      r.question='Customer question '+r.turn+' · '+r.sector.replace(/-\d+$/,'').replaceAll('_',' ')
      r.expected='Exact saved answer'
      r.answer=r.pass?'Retrieved the saved answer.':r.abstained?'Abstained.':'Different answer.'
    }
    r.result=r.pass?'Pass':'Miss'
    r.route=r.calls?'Gemini attempted':r.blocked?'Provider blocked':r.throttled?'Provider cooldown':'Local'
  }
  const pairs=by(rows,r=>[r.sector,r.thread,r.turn].join('|'))
  const threads=by(rows,r=>[r.sector,r.surface,r.thread].join('|'))
  for(const [a,b,...others] of pairs){
    assert.ok(!others.length && a.surface==='agent' && b.surface==='widget' &&
      a.question===b.question && a.expected===b.expected)
  }
  for(const r of rows) assert.equal(typeof r.pass,'boolean')
  assert.equal(pairs.length,expected)
  assert.equal(threads.length,phase12?(retail?1024:policies?72:432):(retail?680:policies?48:336))
  const segment=group=>['agent','widget','both'].map(s=>score(group.filter(r=>s==='both'||r.surface===s))).join(' | ')
  const all=Object.groupBy(rows,r=>r.surface)
  const categories=Object.groupBy(rows,r=>r.category)
  const http=rows.filter(r=>r.calls)
  const summary={
    'All':rows,
    'Reserved group':rows.filter(r=>r.holdout),
    'Local, no provider attempt or failure':rows.filter(r=>!r.calls&&!r.blocked&&!r.throttled&&!r.providerFailed),
    'Gemini attempted':http,
    'HTTP 200 on every attempt':http.filter(r=>r.calls===r.http.length && r.http.every(n=>n===200)),
    'Reasoning path with HTTP 200':http.filter(r=>r.http.includes(200) && r.path==='reasoning' && !r.providerFailed),
    'Provider throttled, blocked or failed':rows.filter(r=>r.providerFailed||r.throttled||r.blocked),
    'Local review fallback':rows.filter(r=>r.review),
    'Local policy selection':rows.filter(r=>r.path==='verified_policy'),
    'Reserved policies':rows.filter(r=>r.category==='Policy' && r.holdout),
    'Total budgets and revisions':rows.filter(r=>['Minimum spend','Total revision','Double budget'].includes(r.category)),
    'Mixed language estimates':rows.filter(r=>r.category.endsWith(' estimate')),
    ...(retail ? Object.groupBy(rows,r=>r.sector.replace(/-\d+$/,'').replaceAll('_',' ')) : {
      'Multilingual':rows.filter(r=>/Telugu|Hindi|Hinglish/.test(r.category)),
      'Supported prices and calculations':rows.filter(r=>/^(Rate|Quote|Correction|Increment|Reduction|Budget|Minimum|Compare|Comparison follow-up|Basket|Ordinal|Revised budget|Recommendation|Hindi|Hinglish|Telugu|Roman Telugu)$/.test(r.category)),
    }),
  }
  const report=['# '+labels[name],'', '| Group | Private agent | Public widget | Combined |','| --- | ---: | ---: | ---: |']
  for(const [label,list] of Object.entries({...summary,...categories})) if(list.length)report.push('| '+label+' | '+segment(list)+' |')
  report.push('', 'Both sides correct on '+joint(pairs)+' pairs. All turns passed in '+joint(threads)+' threads. '+
    pairs.filter(([a,b])=>a.pass!==b.pass).length+' pairs disagreed on pass/fail.',
    '', 'Visibility markers detected in '+rows.filter(r=>r.leak).length+' replies. Source shown on '+rows.filter(r=>r.cited).length+' replies. '+
    (retail?'Customer text omitted.':new Set(rows.map(r=>r.question)).size+' distinct question strings.'),
    '', '| Route | Attempts | HTTP responses | Timeouts | Blocked turns | Median | p95 |',
    '| --- | ---: | --- | ---: | ---: | ---: | ---: |')
  for(const [label,list] of Object.entries({...all,Total:rows,'Gemini turns':http})){
    const ms=list.map(r=>r.ms)
    const counts=Object.entries(Object.groupBy(list.flatMap(r=>r.http),n=>n)).map(([status,v])=>status+' × '+v.length)
    report.push('| '+[label,list.reduce((n,r)=>n+r.calls,0),counts.join(', ')||'—',list.filter(r=>r.timeout).length,
      list.filter(r=>r.blocked).length,quantile(ms,.5),quantile(ms,.95)].join(' | ')+' |')
  }
  report.push('','Provider attempts with no HTTP status recorded at display time '+http.reduce((n,r)=>n+r.calls-r.http.length,0)+'.',
    'Gemini HTTP time to headers for responses, p95 '+quantile(http.flatMap(r=>r.providerMs?.slice(0,r.http.length)||[]),.95)+'. Other latency figures measure browser submission to the rendered answer.')
  await writeFile(file(name+'.md'),report.join('\n')+'\n')
  await writeFile(file(name+'.csv'),'\ufeff'+[columns.join(','),...rows.map(r=>columns.map(k=>cell(r[k])).join(','))].join('\r\n')+'\r\n')
  data[labels[name]]=rows
  console.log(name,segment(rows),joint(threads))
}

let markup=await readFile(new URL('./compare.html',import.meta.url),'utf8')
if(phase12) markup=markup.replaceAll('Phase 11','Phase 12').replaceAll('PHASE 11','PHASE 12')
const safe=JSON.stringify(data).replaceAll('<','\\u003c')
await writeFile(file('comparison.html'),markup.replace('DATA_HERE',()=>safe))

