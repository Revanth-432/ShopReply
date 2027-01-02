import { useEffect, useState } from 'react'
import './AuthExperience.css'
import { Wordmark } from './Brand.jsx'
import AuthObject from './motion/AuthObject.jsx'

import { copyrightYear } from './workspaceData.js'

const icons = {
  replay: <path d="M3 4v6h6M3 10a9 9 0 1 1 2 8" />,
  eye: <><path d="M2 12Q12 -3 22 12Q12 27 2 12Z" /><circle cx="12" cy="12" r="3" /></>,
  hidden: <path d="M3 3l18 18M9 5.6q7-2.4 13 6.4a19 19 0 0 1-3 3.7M6 7.2A19 19 0 0 0 2 12q6 9 14 6m-7-8a3.6 3.6 0 0 0 5 5" />,
  pause: <path strokeWidth="3" d="M8.5 6v12m7-12v12" />,
  play: <path d="M7 5v14l12-7z" />,
  chat: <path d="M20 13v2a3 3 0 0 1-3 3H9l-5 3V7a3 3 0 0 1 3-3h6M18 2l1.3 3.7L23 7l-3.7 1.3L18 12l-1.3-3.7L13 7l3.7-1.3Z" />,
  products: <><path d="m12 2 9 5v10l-9 5-9-5V7l9-5Zm0 10L3 7m9 5 9-5m-9 5v10M7.5 4.5l9 5" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4m10-4v4M3 10h18M8 15l2.5 2.5L16 13" /></>,
  language: <path d="M3 6h11M8.5 3v3m3 0Q10 14 3 17m2-8q2 4 6 6m1 6 5-12 5 12m-8-4h6" />,
  human: <><path d="M3 15v-3a9 9 0 0 1 18 0v5q0 4-5 4h-3" /><rect x="3" y="12" width="4" height="6" rx="1.5" /><rect x="17" y="12" width="4" height="6" rx="1.5" /></>,
  cut: <><circle cx="6" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="M8 8l12 12m-12-4L20 4" /></>,
  trim: <path d="M3 3h18v4H3zM6 7v4l3 2v7a3 3 0 0 0 6 0v-7l3-2V7m-6 7v2" />,
  phone: <path d="M7 3H4q-2 0-1 4 3 11 14 14 4 1 4-1v-4l-5-2-2 2-6-6 2-2-2-5Z" />,
  check: <path d="m4 12 5 5L20 6" />,
}

export function AuthIcon({ name, size = 18 }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">{icons[name]}</svg>
}

const scenarios = [
  ['chat', 'Services', 'What services do you offer?', 'We offer haircuts, hair spa and beard trimming. How can I help you today?'],
  ['products', 'Prices', 'Show me services under ₹500.', 'Here are two options under ₹500.'],
  ['calendar', 'Appointments', 'Can I book a haircut tomorrow?', 'Here are the available appointment times.'],
  ['language', 'Languages', 'Mee shop timings enti?', 'Maa shop Monday nunchi Saturday varaku, 10 AM nunchi 7 PM varaku open untundi.'],
  ['human', 'Handoff', 'I want to speak with someone.', 'I can help you request a callback from our team.'],
]

function SampleChat({ scene, step, selection, select }) {
  const [kind, , question, reply] = scenarios[scene]
  const typing = <span className="sr-typing" aria-label="Typing" role="img"><i /><i /><i /></span>
  return <>
    <p className="sr-question" lang={kind === 'language' ? 'te-Latn' : 'en'}>{question}</p>
    <div className="sr-sender"><span><AuthIcon name="chat" size={16} /></span>
      Glow Studio <small>AI assistant</small>
    </div>
    {step === 0 ? typing : <div className="sr-answer" lang={kind === 'language' ? 'te-Latn' : 'en'}>
      {reply}
      {kind === 'products' && <div className="sr-services">
        <div><AuthIcon name="cut" />Haircut <b>₹400</b></div>
        <div><AuthIcon name="trim" />Beard Trim <b>₹150</b></div>
      </div>}
      {kind === 'calendar' && <div className="sr-slots">
        {['10:00 AM', '11:30 AM', '2:00 PM'].map(time => <button type="button" key={time}
          aria-pressed={selection === time} onClick={() => select(time)}>{time}</button>)}
      </div>}
      {kind === 'human' && <button className="sr-callback" type="button" onClick={() => select('callback')} disabled={!!selection}>
        <AuthIcon name={selection ? 'check' : 'phone'} size={15} />{selection ? 'Sample callback requested' : 'Try a sample callback'}
      </button>}
    </div>}
    {step > 0 && kind === 'chat' && <span className="sr-time">Just now</span>}
    {kind === 'language' && step >= 2 && <>
      <p className="sr-question" lang="te-Latn">Parking unda?</p>
      {step === 2 ? typing : <p className="sr-answer" lang="te-Latn">Avunu, shop venakala free parking undi.</p>}
    </>}
    {kind === 'calendar' && selection && <p className="sr-confirmation"><AuthIcon name="check" size={16} />Sample appointment request ready for confirmation.</p>}
  </>
}

export function InteractiveChatDemo() {
  const [scene, setScene] = useState(0)
  const [step, setStep] = useState(0)
  const [selection, setSelection] = useState('')
  const [paused, setPaused] = useState(false)
  const [hover, setHover] = useState(false)
  const [reduced, setReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [hidden, setHidden] = useState(document.hidden)
  const still = paused || reduced || hover

  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const motion = () => setReduced(media.matches)
    const visibility = () => setHidden(document.hidden)
    media.addEventListener('change', motion)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      media.removeEventListener('change', motion)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [])

  useEffect(() => {
    if (still || hidden) return
    const [kind] = scenarios[scene]
    const last = kind === 'language' ? 3 : kind === 'calendar' ? 2 : 1
    const timer = setTimeout(() => {
      if (step >= last) {
        setScene((scene + 1) % scenarios.length)
        setStep(0)
        setSelection('')
      } else {
        setStep(step + 1)
        if (kind === 'calendar' && step === 1) setSelection('11:30 AM')
      }
    }, step >= last ? 10000 : step === 1 ? 1700 : 850)
    return () => clearTimeout(timer)
  }, [scene, step, still, hidden])

  function choose(index) {
    setScene(index)
    setStep(3)
    setSelection('')
    setPaused(true)
  }

  function replay() {
    setScene(0)
    setStep(0)
    setSelection('')
    setPaused(false)
    setHover(false)
  }

  return <section id="demo" className="sr-demo" aria-label="ShopReply interactive demo"
    onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
    onFocus={event => { if (!event.target.closest('.sr-motion')) setPaused(true) }}>
    <div className="sr-stage">
      <div className="demo-window">
      <header><span className="tile-icon"><AuthIcon name="chat" size={21}/></span><div><strong>Glow Studio</strong><small>Customer chat</small></div><span>Sample data</span></header>
      <div className="sr-thread" aria-live={paused || reduced ? 'polite' : 'off'} aria-atomic="true">
        <SampleChat key={scene} scene={scene} step={still ? 3 : step} selection={selection}
          select={value => { setPaused(true); setSelection(value) }} />
      </div>
      </div>
      <div className="demo-alert"><span className="tile-icon"><AuthIcon name={scene === 2 ? 'calendar' : 'human'} size={19}/></span>
        <div><strong>{scene === 2 ? 'Appointment request' : 'New enquiry'}</strong>
        <small>{scene === 2 ? (selection || 'Choose a time') : scene === 4 ? 'Callback request' : 'Glow Studio · Website'}</small></div>
      </div>
    </div>
    <div className="sr-caption">

      <div>Interactive demo
        {!reduced && <button className="sr-motion" type="button" aria-label={paused ? 'Resume demo' : 'Pause demo'}
          onClick={() => { setPaused(!paused); setHover(false) }}><AuthIcon name={paused ? 'play' : 'pause'} size={15} /></button>}
        <button className="sr-motion" aria-label="Replay demo" onClick={replay}><AuthIcon name="replay" size={16}/></button>
      </div>
    </div>
    <div className="sr-scenes" role="group" aria-label="Demo scenario">
      {scenarios.map(([icon, label], index) => {
        return <button key={icon} type="button" aria-pressed={scene === index} onClick={() => choose(index)}>
          <AuthIcon name={icon} size={21} />{label}
        </button>
      })}
    </div>
  </section>
}

export function AuthExperience({ themePicker, children, registering }) {
  return <main className="sr-auth" data-register={registering}>
    <section className="sr-account" aria-labelledby="sr-auth-title">
      <header><Wordmark /><a href="/#home">← Back to home</a></header>
      {children}
      <footer><span>© {copyrightYear} ShopReply</span>{themePicker}</footer>
    </section>
    <AuthObject registering={registering}/>
  </main>
}
