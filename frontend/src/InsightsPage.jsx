import { ownerFetch as fetch } from './ownerFetch.js'
import { useEffect, useState } from 'react'

import { Icon, Loading } from './Interface.jsx'
import { titles } from './workspaceData.js'

function AppointmentChart({ pending, confirmed }) {
  const percent = Math.round(confirmed / (pending+confirmed) * 100)
  return <div className="appointment-chart" tabIndex={0} role="img"
    aria-label={pending+' pending, '+confirmed+' confirmed ('+percent+'%)'}>
    <svg viewBox="0 0 120 120" aria-hidden="true">
      <circle cx="60" cy="60" r="50" pathLength="100"/>
      <circle cx="60" cy="60" r="50" pathLength="100" strokeDasharray="100" strokeDashoffset={100 - percent}/>
    </svg>
    <b>{pending+confirmed}</b>
    <span role="tooltip">{percent}% confirmed</span>
  </div>
}

function ChatActivity() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(false)
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let timer
    async function load() {
      try {
        const response = await fetch('/api/insights/chat', { signal:controller.signal })
        if (!response.ok) throw Error()
        const result = await response.json()
        if (controller.signal.aborted) return
        setData(result)
        setError(false)
        if (result.index.processing) timer = setTimeout(load, 5000)
      } catch {
        if (!controller.signal.aborted) setError(true)
      }
    }
    load()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [refresh])

  const index = data?.index
  return <section className="panel">
    <div className="row"><h2>Chat activity</h2>
      <button className="auth-switch" onClick={() => setRefresh(n => n+1)}>Refresh</button>
    </div>
    {error ? <p role="alert">Could not load chat activity. Please refresh.</p> :
      !data ? <Loading label="Loading chat activity"/> : <>
        <p className="widget-note">Today, {data.day} UTC · Counts show how chat responded. Accuracy requires a review.</p>
        <div className="report-grid">
          {data.surfaces.map(s => <div key={s.surface}>
            <h3>{s.surface === 'agent' ? 'Agent preview' : 'Public widget'}</h3>
            {!s.requests ? <p className="knowledge-empty">No questions today.</p> :
              <dl style={{margin:0}}>
                {[
                  ['Questions', s.requests], ['Answered', s.answered], ['Partial answers', s.partial],
                  ['No answer', s.misses], ['Unavailable', s.failures], ['Call limit reached', s.capped],
                  ['Average response', s.averageMs+' ms'], ['Model calls', s.providerCalls+' / '+s.limit],
                  ['Saved selections reused',s.cached], ['Timeouts',s.timeouts], ['Throttled',s.throttled],
                  ['Reported tokens', (s.inputTokens+s.outputTokens).toLocaleString()],
                ].map(([label,value]) => <div className="row" key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
              </dl>}
          </div>)}
        </div>
        <h3>Published sources</h3>
        <p role="status">{index.ready} indexed · {index.passages} passages · {index.processing} processing · {index.onDemand} indexed on demand</p>
        {index.failed > 0 && <p role="alert">Indexing failed for {index.failed} sources. Search still runs on demand. Review the sources before publishing again.</p>}
      </>}
  </section>
}

export default function InsightsPage({ go, activity, onOpen }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const response = await fetch('/api/insights', { signal: controller.signal })
        if (!response.ok) throw new Error()
        const result = await response.json()
        if (!controller.signal.aborted) setData(result)
      } catch {
        if (!controller.signal.aborted) setError('Could not load insights. Please try again.')
      }
    }
    load()
    return () => controller.abort()
  }, [])

  if (error) return <p role="alert" className="api-alert">{error}</p>
  if (!data) return <Loading label="Loading insights"/>
  const { callbacks, pending, confirmed, openGaps } = data

  const total = pending + confirmed
  return <div className="overview">
    <div className="tiles metrics">
      {[
        ['leads','Callback requests',callbacks,'leads'],
        ['calendar','Pending appointments',pending,'appointments'],
        ['check','Confirmed appointments',confirmed,'appointments'],
      ].map(([icon,title,value,page]) =>
        <button key={title} className="panel" onClick={() => go(page)}>
          <span className="tile-icon"><Icon name={icon} size={21}/></span>
          <span>{title}<strong>{value.toLocaleString()}</strong></span><Icon name="chevron"/>
        </button>)}
    </div>
    <div className="actions short">
      <button onClick={() => go('knowledge','text')}><Icon name="knowledge"/>Add source</button>
      <button onClick={() => go('catalogue','new')}><Icon name="catalogue"/>Add item</button>
      <button onClick={() => go('preview')}><Icon name="chat"/>Preview chatbot</button>
      <button onClick={() => go('widget')}><Icon name="embed"/>Widget installation</button>
    </div>
    <div className="report-grid">
      <section className="panel">
        <h2>Appointment overview</h2>
        <p className="widget-note">Pending and confirmed requests · All time</p>
        {total ? <div className="distribution">
          <AppointmentChart confirmed={confirmed} pending={pending}/>
          <div><p>Pending <b>{pending}</b></p><p>Confirmed <b>{confirmed}</b></p></div>
        </div> : <p className="empty-state">No pending or confirmed appointments yet.</p>}
      </section>
      <section className="panel">
        <div className="row"><h2>Knowledge gaps</h2><button className="auth-switch" onClick={() => go('knowledgeGaps')}>Review all →</button></div>
        <p className="widget-note">Top open questions by times flagged</p>
        {openGaps.length ? openGaps.map(gap => <div className="gap-bar" tabIndex={0} key={gap.question} data-tip={gap.count+' flags'}>
          <div className="row"><span>{gap.question}</span><b>{gap.count}</b></div>
          <div><i style={{width: (gap.count / openGaps[0].count * 100)+'%'}}/></div>
        </div>) : <p className="empty-state">No open knowledge gaps. Flag unanswered questions in Agent preview.</p>}
      </section>
    </div>
    <ChatActivity/>
    <section className="panel activity">
      <h2>Recent activity</h2>
      {activity?.length ? activity.map(item => <button className="row" key={item.id} onClick={() => onOpen(item)}>
        <Icon name={item.kind === 'appointment' ? 'calendar' : 'chat'}/>{titles[item.kind]}
        <time>{new Date(item.createdAt).toLocaleString()}</time><Icon name="chevron" size={16}/>
      </button>) : <p className="knowledge-empty">{activity ? 'New enquiries, callbacks and appointments will appear here.' : 'Check notifications for recent activity.'}</p>}
    </section>
  </div>
}
