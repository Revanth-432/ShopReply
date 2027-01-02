// Reproducible, local-only retrieval test on UC San Diego's Amazon Q&A data.
// No eval of Python literals. Keep only clean single-line ASCII examples.
// Source texts and item identifiers are never copied into reports or logs.
import { gunzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const categories={
  Appliances:'7067FA897174962B6406EEE9765701A9905A6707A4D7573CE9A46418AF6223A1',
  Arts_Crafts_and_Sewing:'0DA05D8916C244C304527FC802692210DECA6052AE73FCAA163F8A870074C785',
  Office_Products:'443608E5105E0F00ACDB98DAF80AA26E2A7CE64C653170D5B7391E38E8E5E98F',
  Pet_Supplies:'1F3C4F2FAB36858D1B9A7D4B232EAED95261EEAD62DFEF992D23F93BABCC4280',
}
const seen=new Set()
const privateData=/[@<>\\]|https?:|www\.|(?:\+?\d[ ().-]*){7,}|\b(?:mail|phone|call me|address|contact|password|serial|creds|login|order number|order id|zip code|my name|facebook|instagram|reddit|sex|guns?|ammo|firearm|drugs?|medicine|medication|dosage|diagnos\w*|prescription)\b/i
const shorten=text=>text.toLowerCase().replace(/[^a-z0-9.-]+/g,' ').replace(/\b(?:the|a|an|this|that|is|are|does|do|can|anyone|somebody|my|your|you|could|would|me|i|if|tell|please|thanks|know|it|has|have|there|also|any|someone)\b/g,' ').replace(/\s+/g,' ').trim()
const field=(line,key)=>{
  const m=new RegExp("'"+key+"': (?:'((?:[^'\\\\]|\\\\.)*)'|\"((?:[^\"\\\\]|\\\\.)*)\")").exec(line)
  return (m?.[1]||m?.[2]||'').replace(/\\(['"])/g,'$1').replace(/\s+/g,' ').trim()
}
const hash=t=>createHash('sha256').update(t).digest('hex')
const groups=[]
for (const [category,digest] of Object.entries(categories)) {
  const file=new URL('../../.tmp/phase11/corpus/'+category+'.gz',import.meta.url)
  const products=new Map()
  const bytes=readFileSync(file)
  if(hash(bytes).toUpperCase()!==digest) throw Error('Unexpected benchmark archive for '+category)
  for(const line of gunzipSync(bytes,{maxOutputLength:64*1024*1024}).toString().split('\n')){
    const id=field(line,'asin'),q=field(line,'question'),a=field(line,'answer')
    if (!id || q.length<22 || q.length>145 || a.length<14 || a.length>220 || !q.endsWith('?') ||
      /[^\x20-\x7e]/.test(q+a) || privateData.test(q+' '+a) || !/^[a-z]/i.test(q) ||
      /\b(?:sorry|don't know|not sure|no idea|never tried|cannot answer|i think|maybe|i guess|i believe)\b/i.test(a)) continue
    const title=shorten(q)
    if(title.split(' ').length<3 || title.length>115 || title===q.toLowerCase().slice(0,-1) || seen.has(title)) continue
    seen.add(title)
    const entries=products.get(id)||[]
    if(entries.some(x=>x.a===a)) continue
    entries.push({q,a,title})
    products.set(id,entries)
  }
  for(const [id,rows] of products) if (rows.length>=6) groups.push({category,rows:rows.slice(0,6),sort:hash(id)})
}

const counts={}
export const retail=groups.sort((a,b)=>a.sort.localeCompare(b.sort)).filter(s=>
  (counts[s.category]=(counts[s.category]||0)+1)<=130).slice(0,340).map(({category,rows},i)=>({
    sector:category+'-'+(i+1),name:'Test store '+(i+1),i,holdout:i>=255,category,
    faqs:rows.map(({q,a,title},j)=>({question:j%3===0?q:title+'?',answer:a})),
    threads:[rows.map(({q,a},j)=>[j%3===0?'Original FAQ':'Shortened FAQ',q,a,t=>t===a])],
  }))
if(retail.length!==340 || new Set(retail.flatMap(s=>s.threads[0].map(t=>t[1]))).size!==2040) {
  throw Error('Expected 340 products and 2040 distinct customer questions')
}

