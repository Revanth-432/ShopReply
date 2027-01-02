// Run in a dedicated process. Simulated client addresses exist only here.
import { once } from 'node:events'
import { randomBytes, randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { testDatabaseUri } from '../../test/database.js'
import app, { connectDatabase } from '../../src/server.js'
import Shop from '../../src/models/Shop.js'
import { readChatUsage } from '../../src/services/chatUsage.js'

const uri=testDatabaseUri()
if(process.env.NODE_ENV!=='test'||new URL(uri).hostname!=='127.0.0.1') throw Error('Use a loopback test database')
Object.assign(process.env,{SHOPREPLY_AGENT_ENABLED:'true',SHOPREPLY_AGENT_GEMINI_API_KEY:'offline',
  SHOPREPLY_PUBLIC_AGENT_ENABLED:'true',SHOPREPLY_WIDGET_DAILY_CALLS:'0'})
const dbName='sr_load_'+randomUUID().replaceAll('-','')
const id=()=>randomBytes(16).toString('hex')
const widget=id()
let server
try {
  await connectDatabase(uri,{dbName})
  if(mongoose.connection.name!==dbName) throw Error('Unexpected database')
  const shop=await Shop.create({ownerId:new mongoose.Types.ObjectId(),key:id(),shopName:'Test hire',publicWidgetId:widget,
    widgetEnabled:true,widgetAgentEnabled:true,knowledgeSources:[{title:'Rates',content:'Private',published:true,
      publishedContent:'Item | Common uses | Rate (INR/day)\nBike | Leisure | 120\nTent | Camping | 150'}]})
  app.set('trust proxy','loopback')
  server=app.listen(0,'127.0.0.1')
  await once(server,'listening')
  const url='http://127.0.0.1:'+server.address().port+'/api/public/widgets/'+widget+'/chat'
  async function wave(n,network,shared=false) {
    const rows=await Promise.all(Array.from({length:n},async (_,i)=>{
      const start=performance.now()
      const quantity=2+i
      const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',
        'X-Forwarded-For':'192.0.'+network+'.'+(shared?1:i+1)},
        body:JSON.stringify({chatId:id(),question:quantity+' days of Bike'})})
      const {answer}=await response.json()
      const ok=response.status===200 && answer.includes('₹'+(quantity*120).toLocaleString('en-IN')) && !answer.includes('Private')
      return {ok,status:response.status,ms:Math.round(performance.now()-start)}
    }))
    const times=rows.map(r=>r.ms).sort((a,b)=>a-b)
    const valid=rows.filter(r=>r.ok).length
    const throttled=rows.filter(r=>r.status===429).length
    console.log({clients:n,shared,valid,throttled,p50:times[Math.ceil(n*.5)-1],p95:times[Math.ceil(n*.95)-1],max:times.at(-1)})
    assert.equal(valid,shared?40:n)
    assert.equal(throttled,n-valid)
  }
  await wave(50,2)
  await wave(100,3)
  await wave(50,4,true)
  const {surfaces}=await readChatUsage(shop._id)
  assert.equal(surfaces[1].providerCalls,0)
  assert.equal(surfaces[1].requests,190)
} finally {
  server?.close()
  if(mongoose.connection.name===dbName) await mongoose.connection.dropDatabase()
  await mongoose.disconnect()
}

