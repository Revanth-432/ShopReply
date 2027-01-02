import { useLayoutEffect, useRef, useState } from 'react'
import { Arrow, Logo } from './Brand.jsx'
import { Drawer, Icon, ThemePicker } from './Interface.jsx'
import { InteractiveChatDemo } from './AuthExperience.jsx'
import { plans } from './planData.js'
import { mountExhibit } from './motion/exhibit.js'
import { copyrightYear } from './workspaceData.js'
import './motion/exhibit.css'

function Register() {
  return <a className="cta" href="#register">Get started <Arrow/></a>
}

function Display({ children, as: Tag }) {
  return <Tag className="big" aria-label={children}>
    <span aria-hidden="true">{Array.from(children, (letter, index) =>
      <i key={index}>{letter === ' ' ? '\u00a0' : letter}</i>)}</span>
  </Tag>
}

function Conversation({ explore }) {
  const [language, setLanguage] = useState('en')
  const telugu = language==='te'
  return <section id="agents">
    <div className="dialogue copy">
      <h2>In their words.</h2>
      <div className="languages">
        <button aria-pressed={!telugu} onClick={()=>setLanguage('en')}>English</button>
        <button aria-pressed={telugu} lang="te" onClick={()=>setLanguage('te')}>తెలుగు</button>
      </div>
      <div className="exchange" aria-live="polite">
        <small>Customer</small><p lang={language}>{telugu?'కాటన్ ధర ఎంత?':'What is the price of cotton?'}</p>
        <small>ShopReply</small><p lang={language}>{telugu?'కాటన్ మీటరుకు ₹145. ఒక్కో రంగుకు కనీసం 500 మీటర్లు ఆర్డర్ చేయాలి.':'Cotton is ₹145 per metre, with a minimum order of 500 metres per shade.'}</p>
      </div>
      <small>Illustrative conversation · Fabric shop</small>
      <div className="extra"><button onClick={()=>explore('Agents')}>Explore agents</button>
        <button onClick={()=>explore('Chat demo')}>Try sample chat</button></div>
    </div>
  </section>
}

function Outcomes() {
  const [appointments, select] = useState(false)
  return <section id="customers">
  <div className="work copy"><h2>Over to you.</h2>
   <p>When a customer needs a person, the conversation continues in your dashboard.</p>
   <div className="desk"><div className="example-shop"><Logo/> Fabric shop <small>Owner demo</small></div>
    <div className="tabs"><button aria-pressed={!appointments} onClick={()=>select(false)}>Leads</button><button aria-pressed={appointments} onClick={()=>select(true)}>Appointments</button></div>
    <div id="inbox" aria-live="polite">
     {appointments?<div><span>Fabric consultation<small>Saturday, 11 am · Asia/Kolkata</small></span><em>Pending</em></div>
       : <><div><span>Ask a person<small>Can I order a sample first?</small></span><em>New</em></div><div><span>Callback request<small>Bulk cotton order</small></span><em>New</em></div></>}
    </div>
   </div>
  </div>
 </section>
}

let visited = false
export default function Landing() {
  const root = useRef(null)
  // A Strict Mode effect replay is still the same visit, even after a paint.
  const playIntro = useRef(!visited)
  const [panel, explore] = useState(location.hash === '#demo' ? 'Chat demo' : null)
  useLayoutEffect(()=>{
    const release = mountExhibit(root.current, playIntro.current)
    visited = true
    return release
  },[])
  return <>
    <div ref={root} className="motion-site">
      <header>
       <a className="sig" href="#hello" aria-label="ShopReply home"><Logo/></a>
       <nav id="links"><a href="#about">About</a><a href="#agents">Agents</a><a href="#plans">Plans</a></nav>
       <div className="right"><a href="#login">Login</a><a href="#register">Get started <Arrow/></a><button id="burger" aria-label="Menu" aria-controls="links" aria-expanded="false"><i></i><i></i></button></div>
      </header>
      <main>
      <div id="exhibit">
       <div className="shadows" aria-hidden="true"><i></i><i></i><i></i></div>
       <canvas aria-hidden="true" id="model"></canvas>
       <div id="backup" aria-hidden="true"></div>
       <section id="hello">
        <Display as="h1">ShopReply</Display>
        <div className="motion-intro copy">
         <strong>AI for your<br/>website.</strong>
         <div><p>ShopReply answers customers from your business information, recommends products and takes appointment requests.</p>
         <Register/></div>
        </div>
       </section>
       <section id="about">
        <div className="explain copy"><h2>Teach your assistant.</h2><p>Start with the information you already have. Review what ShopReply reads, then choose what customers can see.</p>
        <div className="sources"><div><b>FAQs</b>Order minimums</div><div><b>PDF</b>Fabric guide</div><div><b>Catalogue</b>Cotton by the metre</div></div></div>
        <Display as="div">Knowledge</Display>
       </section>
       <Conversation explore={explore}/>
       <section id="layers">
        <div className="layercopy copy"><h2>Inside <br/>a reply.</h2><p>Follow one question from a published source to the customer’s next step.</p></div>
        <ol className="key"><li>Business knowledge</li><li>Customer question</li><li>Knowledge retrieval</li><li>AI-assisted response</li><li>Customer action</li></ol>
       </section>
       <Outcomes/>
       <section id="plans">
        <div className="pricing copy">
         <h2>Plans.</h2>
         <div className="compare">
           {plans.map(plan=><div key={plan.name}>
             <h3>{plan.name}</h3><p>{plan.price} <small>/ month</small></p>
             <ul>{plan.features.map(feature=><li key={feature}>{feature}</li>)}</ul>
             {plan===plans[0]?<Register/>:<strong>Premium coming soon</strong>}
           </div>)}
         </div>
         <small>Proposed monthly plans. No billing or usage limits are applied here.</small>
        </div>
       </section>
       <section id="start">
        <div className="final copy"><h2>Meet ShopReply.</h2><Register/></div>
        <Display as="div">Start replying.</Display>
        <footer><span>© {copyrightYear} ShopReply</span><button onClick={()=>explore('About ShopReply')}>About</button><a href="#login">Login</a><a href="#hello">Back to top ↑</a></footer>
       </section>
       <a className="pager" href="#about"><Arrow/><span>Scroll to explore</span></a>
      </div>
      </main>
    </div>
    {panel && <Drawer title={panel} onClose={()=>explore(null)}>
      <div className="landing-details">
        {panel==='Agents'?<Agents/>:panel==='Chat demo'?<InteractiveChatDemo/>:<><ThemePicker/><About/></>}
      </div>
    </Drawer>}
  </>
}

const steps = [
  ['knowledge','Add your business information','Save answers, policies and prices. Upload a PDF and review the extracted text.'],
  ['chat','Configure your AI assistant','Test answers in private. Choose which FAQs, documents and catalogue items visitors can see.'],
  ['embed','Embed ShopReply on your website','Copy one line of code to give visitors a place to ask questions and request appointments.'],
  ['leads','Manage customers from one dashboard','Reply to enquiries, review callback requests and make booking decisions.'],
]
const agents = [
  ['chat','Customer Support Agent','Helps answer questions using business information.','Website chat','Where can I park?','Free parking is available behind the studio.'],
  ['catalogue','Product Recommendation Agent','Suggests products and services within a budget.','Private agent preview','Anything under ₹500?','Haircut · ₹400\nBeard Trim · ₹150'],
  ['calendar','Appointment Agent','Checks the schedule and helps prepare a request for review.','Private agent preview','Can I book a haircut tomorrow?','11:30 AM is available. Submit a request for the studio to confirm.'],
  ['leads','Lead Agent','Helps owners review enquiries and draft a response. Nothing is sent automatically.','Owner tools','How much for a group session?','Ask how many people are coming before preparing a quote.'],
  ['knowledge','Knowledge Assistant','Finds saved answers in FAQs and approved documents.','Knowledge retrieval','Do you open on Sundays?','We’re open Monday to Saturday, 10 AM to 7 PM. We’re closed on Sundays.'],
  ['insights','Insights Assistant','Shows recorded requests and frequently flagged questions for the owner to review.','Dashboard reporting','Which questions still need answers?','Open knowledge gap · Do you offer gift cards?'],
]

function Agents() {
  const [selected, select] = useState(0)
  const [icon,title,description,area,question,reply] = agents[selected]
  return <section className="wrap chapter">
    <span className="kicker">Agents</span><h2>Meet your AI support team.</h2>
    <p>Explore how ShopReply helps in customer chat, private previews and owner tools. You stay in control of replies and bookings.</p>
    <div className="agents-grid">
      <div role="group" aria-label="Explore support tools">{agents.map(([name,label], i) =>
        <button key={name} aria-pressed={i === selected} onClick={() => select(i)}><Icon name={name}/>{label}<Icon name="chevron"/></button>)}</div>
      <article key={icon} aria-live="polite">
        <small>Glow Studio demo · {area}</small><h3>{title}</h3><p>{description}</p>
        <div className="sample-question">{question}</div>
        <div className="sample-answer"><Icon name={icon}/>{reply}</div>
      </article>
    </div>
  </section>
}

function About() {
  return <div className="about-band"><section className="wrap chapter">
    <span className="kicker">About ShopReply</span><h2>Customer support that works with your business.</h2>
    <p>Small businesses can build a website assistant from the answers they already give customers. It handles common questions and brings the rest to you.</p>
    <div className="steps">{steps.map(([icon,title,description],i) => <article key={icon}>
      <div className="row"><Icon name={icon} size={23}/>0{i+1}</div><h3>{title}</h3><p>{description}</p>
    </article>)}</div>
    <div className="feature">
      <div><h3>Answers in your customer’s language.</h3><p>Try multilingual replies in the agent preview. Use your catalogue to show relevant services and your own prices.</p></div>
      <div className="panel"><small>Glow Studio · Sample preview</small><p>Mee shop timings enti?</p><strong>Maa shop Monday nunchi Saturday varaku, 10 AM nunchi 7 PM varaku open untundi.</strong></div>
    </div>
    <div className="feature">
      <div><h3>A clear path to a person.</h3><p>Pick up conversations from your inbox. Business insights show callback demand, pending appointments and questions that still need answers.</p></div>
      <div className="panel example-inbox">
        <small>Glow Studio · Sample dashboard</small>
        <div className="row"><Icon name="leads"/><span>Can I speak with someone?</span><b>New</b></div>
        <div className="row"><Icon name="calendar"/><span>Haircut · 11:30 AM</span><b>Pending</b></div>
        <div className="row"><Icon name="gaps"/><span>Do you offer gift cards?</span><b>Knowledge gap</b></div>
      </div>
    </div>
  </section></div>
}
