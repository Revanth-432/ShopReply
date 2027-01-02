import { createTimeline } from 'animejs'
import { makeStudio } from './sculpture.js'
import ivory from './ivory.webp'
import espresso from './espresso.webp'
import copper from './copper.webp'
import exploded from './exploded.webp'

// One native scroll timeline, one canvas and one set of listeners per mount.
export function mountExhibit(root, playIntro) {
const $=s=>root.querySelector(s), all=s=>Array.from(root.querySelectorAll(s))
const scenes=all('#exhibit > section'),canvas=$('#model'),wrap=$('#exhibit')
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const portrait=matchMedia('(max-width:700px) and (orientation:portrait), (max-aspect-ratio:7/10)')
const square=matchMedia('(max-aspect-ratio:11/10)')
const fine=matchMedia('(pointer:fine)')
const signal=new AbortController()
const listen=(el,event,fn,options={})=>el.addEventListener(event,fn,{...options,signal:signal.signal})
let studio,raf=0,W,H,mobile,tablet,travel,poses,offsets,titleScale,titleX,titleY
let px=0,py=0,tx=0,ty=0,chapter=-1,enter,scrollTrack
const mix=(a,b,p)=>a+(b-a)*p
const clamp=x=>Math.max(0,Math.min(1,x))
const ease=p=>p*p*(3-2*p)
const smooth=(a,b,t)=>ease(clamp((t-a)/(b-a)))
const pager=$('.pager'),shadows=all('.shadows i'),labels=all('.key li'),heads=all('.big')
const wordmark=$('h1')
const intro={word:0,nav:0,sub:0,first:0,second:0,main:0}
const flow={p:0}
const scrollSpan=6.18
const introDone=()=>{for(const k of Object.keys(intro))intro[k]=1}
function addFallback(){
 $('#backup').replaceChildren(...[ivory,espresso,copper,exploded].map(src=>{
   const img=new Image()
   img.src=src
   img.alt=''
   return img
 }))
}
function makeModel(){
 try{studio=makeStudio(canvas)}catch{studio=null}
 if(!studio){
  canvas.hidden=true
  addFallback()
 }else{
  canvas.hidden=false
  $('#backup').replaceChildren()
 }
}
function fallback(items,open){
 const imgs=all('#backup img')
 for(const img of imgs)img.hidden=true
 for(const item of items){
  const img=imgs[open>.42?3:[2,0,1][item.finish]]
  img.hidden=false
  Object.assign(img.style,{left:item.x*100+'%',top:item.y*100+'%',width:item.size*(open>.42?2.26:1.38)+'px'})
 }
}
const chars=heads.map(el=>Array.from(el.querySelectorAll('i')))
const sceneWords=[0,1,-1,-1,-1,-1,2]
const pieces=scenes.map(s=>s.querySelector('.copy'))
function layout(){
 W=wrap.clientWidth;H=wrap.clientHeight
 mobile=portrait.matches;tablet=square.matches&&!mobile
 travel=$('main').offsetHeight-H
 studio?.resize(W,H,Math.min(devicePixelRatio,1.8,Math.sqrt(3300000/(W*H))))
 heads.forEach((el,i)=>{
   el.style.removeProperty('font-size')
   const span=el.firstElementChild
   const max=W*(mobile||tablet?[.913,.91,.904]:[.709,.805,.91])[i]
   const f=parseFloat(getComputedStyle(el).fontSize)
   el.style.fontSize=Math.min(f*max/span.offsetWidth,H*[.36,.32,.33][i])+'px'
 })
 // Continue the centered .boot wordmark at its existing size, even on phones.
 const bootSize=Math.min(60,Math.max(36,innerWidth*.05))
 titleScale=Math.min(1,bootSize/parseFloat(getComputedStyle(wordmark).fontSize))
 titleX=(W-wordmark.offsetWidth)/2-wordmark.offsetLeft
 titleY=(H-wordmark.offsetHeight)/2-wordmark.offsetTop
 // Centres in viewport fractions, size capped by both axes. Angles are in radians.
 poses=mobile?[
  [.383,.437,.484,.241,-.33,.47,.27],
  [.375,.66,.561,.266,-.52,-.47,-.17],
  [.672,.259,.49,.255,-.28,.42,.22],
  [.752,.582,.415,.275,-1.26,.03,.035],
  [.465,.749,.46,.225,-.32,-.49,-.21],
  [.71,.793,.354,.181,-.36,.59,.1],
  [.546,.494,.56,.32,-.36,-.42,-.19]
 ]:tablet?[
  [.525,.463,.392,.35,-.34,.45,.25],
  [.26,.494,.5,.49,-.44,-.45,-.21],
  [.775,.49,.395,.44,-.35,.39,.19],
  [.711,.623,.382,.31,-1.26,.03,.035],
  [.236,.51,.427,.45,-.37,-.59,-.27],
  [.815,.181,.216,.21,-.41,.37,.2],
  [.673,.5,.495,.422,-.32,-.53,-.25]
 ]:[
  [.532,.674,.291,.421,-.32,.425,.285],
  [.282,.442,.401,.606,-.53,-.392,-.19],
  [.746,.494,.377,.614,-.30,.51,.174],
  [.778,.513,.294,.398,-1.26,.033,.031],
  [.254,.509,.349,.572,-.38,-.61,-.23],
  [.828,.508,.254,.451,-.39,.62,.266],
  [.677,.329,.286,.449,-.26,-.485,-.198]
 ]
 if(mobile && H<690){
   poses[5][1]=.854;poses[5][3]=.145
   poses[4][1]=.779;poses[4][3]=.198
   poses[2][1]=.213;poses[2][3]=.21
   poses[1][3]=.242;poses[1][1]=.65
 }
 if(!mobile&&!tablet&&W/H>1.87)poses[0][1]=.698
 offsets=mobile?[
   [[.80,.349,.267,.145,-.46,-.53,-.26],[.768,.529,.291,.16,-.41,-.56,-.255]],
   [[.832,.572,.22,.124,-.42,.28,.29],[1.37,.8,.377,.31,-.19,.46,.43]]
 ]:tablet?[
   [[.843,.364,.222,.21,-.48,-.48,-.22],[.18,.517,.213,.177,-.39,.61,-.32]],
   [[1.25,.2,.21,.23,.23,.3,.4],[.32,.98,.35,.32,.45,.3,.4]]
 ]:[
   [[.875,.271,.178,.286,-.31,-.53,-.22],[.844,.656,.228,.358,-.485,-.59,-.297]],
   [[.926,-.27,.221,.27,-.42,.34,.36],[1.29,.88,.38,.47,.18,.61,.37]]
 ]
 schedule()
}
function interp(a,b,t){return a.map((n,i)=>mix(n,b[i],t))}
function buildPose(p){
 const i=Math.min(5,Math.floor(p)),t=smooth(.105,.895,p-i)
 const route=interp(poses[i],poses[i+1],t)
 const bend=4*t*(1-t)
 route[1]+=bend*[-.018,.035,-.03,.04,-.095,.032][i]
 route[4]-=bend*.19;route[5]+=bend*[.075,-.078,.25,.04,-.16,.18][i]
 route[6]+=bend*[-.12,.17,-.14,.08,.245,-.2][i]
 return route
}
function modelItem(pose,finish,enter,open,light){
 const [x,y,w,h,rx,ry,rz]=pose
 const d=1-enter,k=1-open
 // Reveal each object in its own space instead of dropping through the title.
 return {x:x+px*.008*k,y:y+d*.065+py*.009*k,
  size:Math.min(w*W,h*H)*enter,rx:rx+d*.38+py*.073*k,ry:ry-d*.39+px*.119*k,rz:rz+d*.25,open,light,finish}
}
function renderObjects(p){
 const open=smooth(2.39,2.88,p)*(1-smooth(3.135,3.58,p))
 const items=[]
 const t=smooth(.07,.79,p)
 const satellite=[intro.first,intro.second]
 for(let i=0;i<2;i++){
  const a=interp(offsets[0][i],offsets[1][i],t)
  const end=smooth(5.18,5.97,p)
  if(p>4){
   const finalPose=mobile?[[.136,.397,.208,.123,-.3,.54,.22],[.858,.612,.21,.124,-.54,-.21,-.33]]:
   [[.911,.285,.114,.193,-.5,-.36,-.24],[.441,.4,.15,.223,-.53,.41,.23]]
   const pos=interp([i===1?.41:1.3,-.42,.153,.25,.48,-.28,-.42],finalPose[i],end)
   a.splice(0,a.length,...pos)
  }
  const show=p<1.02?1-smooth(.68,.994,p):end
  const item=modelItem(a,i+1,satellite[i],0,-.095+.08*t)
  item.y-=(1-show)*.84
  if(show>0)items.push(item)
  shade(i,item,(i?.075:.045)*show*satellite[i])
 }
 const pose=buildPose(p)
 const main=modelItem(pose,0,intro.main,open,.076*Math.sin(p*2.6))
 items.push(main)
 shade(2,main,.135*(1-open)*intro.main*(1-smooth(5.16,5.84,p)))
 if(studio)studio.render(items);else fallback(items,open)
 labels.forEach((el,i)=>{
   const z=[.243+open*1.42,.065+open*.745,0,-.065-open*.745,-.2-open*1.42][i]
   const unit=-z*Math.sin(main.rx)/(1-z*.095*Math.cos(main.rx))
   const y=H*main.y-unit*main.size*.5
   const t=smooth(.48+i*.087,.64+i*.087,open)
   el.style.transform='translate('+(-14*(1-t))+'px,calc('+y+'px - 50%))'
   el.style.opacity=t
   el.style.setProperty('--extend',t)
 })
}
function shade(i,item,amount){
 const el=shadows[i]
 el.style.opacity=amount
 el.style.transform=`translate(${item.x*W-110}px,${item.y*H+item.size*.55-12}px) scale(${item.size/355},${item.size/440})`
}
function lettering(id,d){
 const line=heads[id]
 const out=clamp(Math.abs(d)*1.46)
 const sign=d<0?1:-1
 if(id===0){
  const k=1-intro.word
  line.style.transformOrigin='center'
  line.style.transform=`translate(${titleX*k}px,${titleY*k-out*H*.58}px) scale(${mix(1,titleScale,k)})`
 }else line.style.transform='translateY('+(sign*out*H*.51)+'px)'
 chars[id].forEach((ch,i)=>{
   const split=smooth(.09+.019*(i%5),.51+.016*(i%3),Math.abs(d))
   const off=split*(i%3===1?-.45:.62)
   ch.style.transform=`translateY(${off*sign}em)`
   ch.style.clipPath=split===0?'none':`inset(${sign===1?split*145-22:-22}% -.2em ${sign===1?-22:split*145-22}% -.2em)`
 })
}
function render(){
 raf=0
 if(document.hidden)return
 px+=(tx-px)*.139;py+=(ty-py)*.139
 let p=clamp(scrollY/travel)*scrollSpan
 if(reduced.matches)p=Math.round(p)
 p=Math.min(6,p)
 scrollTrack.seek(p*1000)
 p=flow.p
 const next=Math.round(p)
 if(next!==chapter){
   all('header nav a').forEach(link=>{
     if(link.hash==='#'+scenes[next].id)link.setAttribute('aria-current','location')
     else link.removeAttribute('aria-current')
   })
   chapter=next
   scenes.forEach((el,i)=>{el.inert=i!==chapter;el.setAttribute('aria-hidden',i!==chapter)})
   pager.href='#'+scenes[(chapter+1)%scenes.length].id
   pager.querySelector('span').textContent=chapter?'0'+(chapter+1)+' / 07':'Scroll to explore'
   pager.hidden=chapter===6
   pager.style.display=chapter===6?'none':'inline-flex'
 }
 scenes.forEach((scene,i)=>{
  const d=p-i,dist=Math.abs(d)
  if(dist>=.76){scene.style.visibility='hidden';return}
  scene.style.visibility='visible'
  const progress=smooth(.105,.724,dist)
  const sign=d>0?-1:1
  const el=pieces[i]
  el.style.translate=`0 ${sign*progress*H*.86+(1-intro.sub)*20}px`
  el.style.clipPath=`inset(${Math.max(0,sign===-1?progress*114:0)}% -8px ${sign===1?progress*114:0}% -8px)`
  el.style.opacity=(1-smooth(.22,.53,dist))*(i===0?intro.sub:1)
  if(sceneWords[i]!==-1)lettering(sceneWords[i],d)
 })
 $('footer').style.opacity=smooth(5.72,6,p)
 $('header').style.opacity=intro.nav
 $('header').style.translate='0 '+((intro.nav-1)*18)+'px'
 pager.style.opacity=intro.sub
 renderObjects(p)
 if(Math.abs(tx-px)+Math.abs(ty-py)>.001)schedule()
}
function schedule(){if(!raf&&!document.hidden)raf=requestAnimationFrame(render)}
// Anime already runs inside an animation frame. A second frame request here
// can coalesce alternate updates and make the zoom look stepped.
function renderIntro(){
 if(raf)cancelAnimationFrame(raf)
 render()
}
function skip(){
 if(enter){enter.cancel();enter=null;introDone()}
 schedule()
}
function to(i,update=true){
 if(i<0)return
 skip()
 if(update&&location.hash!=='#'+scenes[i].id)history.pushState(null,'','#'+scenes[i].id)
 window.scrollTo({top:Math.round(travel*i/scrollSpan),behavior:reduced.matches||!update?'instant':'smooth'})
}
function locationStep(){if(location.hash==='#demo')return 2;return scenes.findIndex(el=>'#'+el.id===location.hash)}
function closeMenu(){
 $('#links').classList.remove('open');$('#burger').setAttribute('aria-expanded','false')
}
listen(root,'click',ev=>{
 const a=ev.target.closest('a,button')
 if(!a)return
 if(a.id==='burger'){
  const expanded=$('#links').classList.toggle('open')
  a.setAttribute('aria-expanded',expanded)
  return
 }
 closeMenu()
 if(a.hash&&a.getAttribute('href').startsWith('#')&&scenes.some(el=>'#'+el.id===a.hash)&&!ev.ctrlKey&&!ev.metaKey){ev.preventDefault();to(scenes.findIndex(el=>'#'+el.id===a.hash))}
})
listen(document,'keydown',e=>{if(e.key==='Escape'&&$('#links').classList.contains('open')){closeMenu();$('#burger').focus()}})
listen(window,'pointermove',e=>{
 if(!fine.matches||reduced.matches||e.pointerType==='touch')return
 tx=e.clientX*2/W-1;ty=e.clientY*2/H-1;schedule()
},{passive:true})
listen(window,'scroll',()=>{if(window.scrollY>1&&enter)skip();schedule()},{passive:true})
listen(window,'resize',layout)
listen(reduced,'change',()=>{skip();px=py=tx=ty=0;layout()})
listen(document,'visibilitychange',()=>{if(document.hidden){cancelAnimationFrame(raf);raf=0;skip()}else schedule()})
listen(window,'hashchange',()=>{if(locationStep()>=0||['','#home'].includes(location.hash))to(Math.max(0,locationStep()),false)})
listen(canvas,'webglcontextlost',e=>{e.preventDefault();studio=null;canvas.hidden=true;addFallback();schedule()})
listen(canvas,'webglcontextrestored',()=>{makeModel();layout()})
makeModel()
scrollTrack=createTimeline({autoplay:false}).add(flow,{p:[0,6],ease:'linear',duration:6000},0)
layout()
if(!playIntro||reduced.matches||locationStep()>0||scrollY>1){
 introDone()
 if(locationStep()>0)to(locationStep(),false)
}else{
 enter=createTimeline({onUpdate:renderIntro,onComplete:()=>{enter=null;introDone();schedule()},defaults:{ease:'outCubic'}})
 .add(intro,{word:[0,1],duration:810,ease:'inOutCubic'},0)
 .add(intro,{nav:[0,1],duration:460},160)
 .add(intro,{sub:[0,1],duration:480},465)
 .add(intro,{first:[0,1],duration:625},355)
 .add(intro,{second:[0,1],duration:650},450)
 .add(intro,{main:[0,1],duration:690},530)
}
render()
return ()=>{
 signal.abort()
 cancelAnimationFrame(raf)
 enter?.cancel()
 scrollTrack.cancel()
 studio?.dispose()
}
}
