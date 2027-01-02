import {shops as previous,conversations as original} from '../phase11/cases.js'

// Independent shop policies, different products and wordings. The full
// sentence must be recovered, not just a shared keyword or number.
const unseen=[
 ['Florist','Fern Parcel','piece','Tulip posy|Iris bunch','gifts','A handwritten card accompanies every bouquet.','Is there something for a personal note with the flowers?'],
 ['Coworking','Corner Rooms','day','Window desk|Quiet desk','remote work','Visitors must sign in at reception before using the desks.','Where should my guest register on arrival?'],
 ['Pottery studio','Stone and Clay','session','Wheel basics|Hand building','beginners','Glazed pieces are ready for pickup after fourteen days.','How long until I can take home the finished piece?'],
 ['Venue hire','Orchid Rooms','hour','Roof lounge|North hall','receptions','Only battery-powered candles are permitted indoors.','Can I light real candles inside the hall?'],
 ['Storage','Box Harbor','night','Compact locker|Wide locker','suitcases','Perishable food cannot be stored in the lockers.','Can I leave fresh produce in my locker?'],
 ['Outdoor rental','Ridge Kit','day','Trail pack|Rain cover','hiking','All equipment must be brought back to the original collection point.','Where should I drop off my rented gear?'],
 ['Dance school','Banyan Steps','session','Rhythm group|Solo practice','beginners','Leave outdoor footwear on the rack beside reception.','Where do I put my street shoes before class?'],
 ['Book binding','Page Workshop','piece','Hard cover|Linen wrap','journals','Manuscripts must be submitted as a single PDF.','What format do you need for the pages I send?'],
 ['Guest house','Bay House','night','Garden suite|Ocean room','families','Guests may leave luggage at the front desk after checkout.','Where can I keep my suitcase after I leave the room?'],
 ['Printing','Paper Trail','piece','Proof card|Sample pack','presentations','Artwork needs a three millimetre bleed on every edge.','How much extra border should I leave for trimming?'],
 ['Cooking school','Stir Studio','session','Bread class|Pastry workshop','families','Aprons and cooking utensils are supplied by the school.','Do I need to bring my own kitchen tools?'],
 ['Instrument hire','Amber Music','day','Travel guitar|Electric guitar','rehearsals','The rental includes a protective case but excludes amplifiers.','Does the guitar come with a carrying case?'],
]
export const shops=[...previous.map(s=>({...s,holdout:false})),...unseen.map(([sector,name,unit,pair,use,policy,ask],n)=>{
  const i=n+previous.length
  return {sector,name,unit,use,policy,ask,fact:policy,i,holdout:true,
    faq:['Where do I collect my order?','Use pickup desk '+(210+i)+'.'],
    location:'The accessible entrance is beside Gate '+(i+1)+'.',
    returns:'Keep the receipt for '+(18+i)+' days.',
    rows:pair.split('|').map((item,j)=>[item,110+13*n+70*j,use,2+j])}
})].map(s=>({...s,extra:81+s.i}))
export const rewriteShop={
  ...shops[15],sector:'Home textiles',name:'Fabric Square',probe:true,
  rows:[['Cotton',145,'Shirts',500],['Linen',320,'Curtains',300]],
  ask:'Can I spruce up my windows?',policy:'Wash linen gently by hand.',fact:'gently by hand',
}
const has=(s,x)=>s.toLowerCase().includes(String(x).toLowerCase())
const money=n=>'₹'+n.toLocaleString('en-IN')
const units={metre:['మీటర్లు','मीटर'],kg:['కిలోలు','किलो'],litre:['లీటర్లు','लीटर'],piece:['ముక్కలు','पीस'],hour:['గంటలు','घंटे'],day:['రోజులు','दिन'],night:['రాత్రులు','रातें'],session:['సెషన్లు','सत्र']}

function advice(s) {
  const [[a,p,,min],[b,q,,m]]=s.rows
  const budget=p*min-1
  const high=p*(min+5)
  const quantity=min+3
  const unit=s.unit+(s.unit==='kg'?'':'s')
  const [te,hi]=units[s.unit]
  const total=money(p*quantity)
  const amount=money(quantity*p+1)
  const mixed=(lang,question,phrase)=>[lang,question,a+' × '+quantity+' = '+total,t=>
    has(t,a)&&t.includes(total)&&t.includes(phrase)&&t.includes(String(quantity))]
  return [
    ['Minimum spend','I have '+money(budget)+'. What would you recommend for '+s.use+'?',a+' minimum '+money(p*min)+' exceeds budget',
      t=>has(t,a)&&has(t,money(p*min))&&has(t,'exceeds the budget')&&!has(t,'booked')],
    ['Total revision','What if I increase my budget to '+money(high)+'?',a+' up to '+(min+5)+' for '+money(high),
      t=>has(t,a)&&has(t,'up to '+(min+5)+' '+unit)&&has(t,money(high))],
    ['Double budget','What if I double it?',a+' up to '+(min+5)*2+' for '+money(high*2),
      t=>has(t,b)&&has(t,'up to '+((min+5)*2).toLocaleString('en-IN')+' '+unit)&&has(t,money(high*2))&&has(t,money(m*q))],
    ['Three sources','How much for '+quantity+' '+unit+' of '+a+' and how much is gift wrap and where do I collect my order?',
      [total,money(s.extra),s.faq[1]].join(' + '),t=>has(t,a)&&has(t,total)&&has(t,'Gift wrap')&&has(t,money(s.extra))&&has(t,s.faq[1])],
    ['Two PDFs','How much for '+quantity+' '+unit+' of '+a+' and where is the accessible entrance?',
      total+' + '+s.location,t=>has(t,total)&&has(t,s.location)],
    mixed('Telugu estimate',quantity+' '+te+' '+a+' ధర ఎంత?','ప్రాథమిక అంచనా'),
    mixed('Hindi estimate',quantity+' '+hi+' '+a+' का दाम कितना है?','मूल अनुमान'),
    mixed('Roman Telugu estimate',amount+' lo '+a+' enni '+unit+' vastayi?','Prathamika anchana'),
    mixed('Hinglish estimate',amount+' mein '+a+' kitne '+unit+' milenge?','Anumaanit keemat'),
    ['Clarification','I have ₹3000. What do you recommend for unlisted use?', 'Clarify before quoting', t=>!t.includes('₹')&&has(t,'Which item')],
  ]
}
export function conversations(s) {
  if(s.probe) return [[null,['Rewrite',s.ask,'Linen at ₹320 per metre',t=>has(t,'linen')&&has(t,'₹320')]]]
  const turns=s.holdout?[[['FAQ',...s.faq,t=>has(t,s.faq[1])]]]:original(s)
  turns[0][1]=['Policy',s.ask,s.policy,t=>t.split('\n')[0]===s.policy]
  return [...turns,advice(s)]
}
