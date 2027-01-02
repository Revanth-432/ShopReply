// Reproducible, local-only retrieval test on UC San Diego's Amazon Q&A data.
// No eval of Python literals. Keep only clean single-line ASCII examples.
// Source texts and item identifiers are never copied into reports or logs.
import { gunzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const categories={
  Home_and_Kitchen:'093E1643968B99DF828F942048F6E5B19B66628D00FE9E428F02561FD90474B2',
  Patio_Lawn_and_Garden:'A83F0B7B7A8169911F30C8A29B93939129317737B23C00710B386E3ED99F50E2',
  Sports_and_Outdoors:'694B40CABA07E513C9829E48D18BC13B16E2318B781D0B060482939617DFD5BA',
  Musical_Instruments:'5952FADA200CFF46E44251504BAC63DA7E5F523A6C24F5FFBD10570C27698787',
}
const seen=new Set()
const privateData=/[@<>\\]|https?:|www\.|(?:\+?\d[ ().-]*){7,}|\b(?:mail|phone|call me|address|contact|password|serial|creds|login|order number|order id|zip code|my name|facebook|instagram|reddit|sex|guns?|ammo|firearm|drugs?|medicine|medication|dosage|diagnos\w*|prescription)\b/i
const shorten=text=>text.toLowerCase().replace(/[^a-z0-9./"'-]+/g,' ').replace(/\b(?:the|a|an|this|that|is|are|does|do|can|anyone|somebody|my|your|you|could|would|me|i|if|tell|please|thanks|know|it|has|have|there|also|any|someone)\b/g,' ').replace(/\s+/g,' ').trim()
const field=(line,key)=>{
  const m=new RegExp("'"+key+"': (?:'((?:[^'\\\\]|\\\\.)*)'|\"((?:[^\"\\\\]|\\\\.)*)\")").exec(line)
  return (m?.[1]||m?.[2]||'').replace(/\\(['"])/g,'$1').replace(/\s+/g,' ').trim()
}
const hash=t=>createHash('sha256').update(t).digest('hex')
const groups=[]
for (const [category,digest] of Object.entries(categories)) {
  const file=new URL('../../.tmp/phase12/corpus/'+category+'.gz',import.meta.url)
  const products=new Map()
  const bytes=readFileSync(file)
  if(hash(bytes).toUpperCase()!==digest) throw Error('Unexpected benchmark archive for '+category)
  for(const line of gunzipSync(bytes,{maxOutputLength:160*1024*1024}).toString().split('\n')){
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
  (counts[s.category]=(counts[s.category]||0)+1)<=225).slice(0,512).map(({category,rows},i)=>({
    sector:category+'-'+(i+1),name:'Test store '+(i+1),i,holdout:i>=384,category,
    faqs:rows.map(({q,a,title},j)=>({question:j%3===0?q:j%3===1?'Could you please tell me '+q.toLowerCase():title+'?',answer:a})),
    threads:[rows.map(({q,a},j)=>[j%3===0?'Original FAQ':j%3===1?'Reframed FAQ':'Shortened FAQ',q,a,t=>t===a])],
  }))
if(retail.length!==512 || new Set(retail.flatMap(s=>s.threads[0].map(t=>t[1]))).size!==3072) {
  throw Error(retail.length+' found. Expected 512 products and 3072 distinct customer questions')
}
