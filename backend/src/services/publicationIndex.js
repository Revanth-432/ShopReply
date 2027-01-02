import Shop from '../models/Shop.js'
import { preparePublishedVectors } from './localSearch.js'
import { multilingualRank } from './multilingualSearch.js'
import { sourceBlocks } from './passages.js'
import { tableEvidence } from './priceTables.js'

// The published subdocument doubles as the durable job. A new publication
// changes the version in the same write as the snapshot. Stale workers cannot
// mark a newer snapshot ready. Retrieval always intersects the current text.
const due = () => ({published:true, $or:[
  {indexState:'queued'}, {indexState:'processing', indexLease:{$lt:new Date()}},
  {indexState:'ready', indexLease:{$lt:new Date()}},
]})
let active = false

async function prepareSnapshot(shopId,passages) {
  const count = await preparePublishedVectors(shopId,passages)
  // E5 is optional. Bound its warm-up to the size of the re-ranker pool.
  // A cold or missing worker still leaves the primary on-disk index usable.
  const rows = [...new Set(passages)].filter(text=>text && !/[|\t]/.test(text)).slice(0,48).map(text=>({text}))
  let timer
  try {
    await Promise.race([
      multilingualRank('',rows,{shopId,visibility:'published',prewarm:true,deadline:Date.now()+5000,trace:{}}),
      new Promise(resolve=>{timer=setTimeout(resolve,5200)}),
    ])
  } catch {
    console.warn('Multilingual warm-up unavailable. Using on-demand retrieval.')
  } finally {clearTimeout(timer)}
  return count
}

export async function buildNextIndex(prepare = prepareSnapshot) {
  const filter = due()
  const lease = new Date(Date.now() + 5*60000)
  const shop = await Shop.findOneAndUpdate({knowledgeSources:{$elemMatch:filter}},
    {$set:{'knowledgeSources.$.indexState':'processing','knowledgeSources.$.indexLease':lease}},
    {returnDocument:'before',projection:{knowledgeSources:{$elemMatch:filter}},timestamps:false}).lean()
  if (!shop) return false
  const source = shop.knowledgeSources[0]
  const match = {_id:shop._id, knowledgeSources:{$elemMatch:{
    _id:source._id, published:true,indexVersion:source.indexVersion,indexState:'processing',indexLease:lease,
  }}}
  try {
    const text=source.publishedContent
    const passages = source.fromReply ? [source.publishedQuestion] :
      [...sourceBlocks(text), ...Array.from(tableEvidence(text),row=>row.text)]
    const count = await prepare(shop._id,passages)
    await Shop.updateOne(match,{$set:{'knowledgeSources.$.indexState':'ready',
      'knowledgeSources.$.indexedPassages':count,
      'knowledgeSources.$.indexLease':new Date(Date.now()+20*86400000)}},{timestamps:false})
  } catch {
    await Shop.updateOne(match,{$set:{'knowledgeSources.$.indexState':'failed'}},{timestamps:false})
  }
  return true
}

export function scheduleIndexing() {
  if (active || process.env.SHOPREPLY_BACKGROUND_INDEX === 'false' ||
    (process.env.NODE_ENV === 'test' && process.env.SHOPREPLY_BACKGROUND_INDEX !== 'true')) return
  active = true
  setImmediate(async () => {
    try {
      while (await buildNextIndex()) await new Promise(resolve=>setTimeout(resolve,25))
    } catch {
      console.warn('Knowledge indexing temporarily unavailable.')
    } finally { active=false }
  })
}

export function indexSummary(shop) {
  const totals = {processing:0,ready:0,failed:0,onDemand:0,passages:0}
  for (const s of shop.knowledgeSources||[]) {
    if (!s.published) continue
    if(s.indexState==='ready') { totals.ready++; totals.passages+=s.indexedPassages||0 }
    else if(s.indexState==='failed') totals.failed++
    else if(s.indexState && process.env.SHOPREPLY_BACKGROUND_INDEX !== 'false') totals.processing++
    else totals.onDemand++
  }
  return totals
}

