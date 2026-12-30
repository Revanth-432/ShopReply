import { useState, useEffect } from 'react'
import { Drawer, Icon, Loading } from './Interface.jsx'
import { groupAppointments } from './board.js'

function Column({ name, records, appointments, open, active }) {
  const [search, filter] = useState('')
  const [status, select] = useState('')
  const results = appointments ? records : records.filter(r =>
    (!status || status === r.status) &&
    [r.name,r.message,r.question,r.phone].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  return <section className={'panel board-column'+(active ? ' chosen' : '')}>
    <h2><Icon name={appointments ? 'calendar' : name === 'Callbacks' ? 'leads' : 'chat'}/>{name} <span>{records.length}</span></h2>
    {!appointments && <div className="filters">
      <input type="search" aria-label={'Search '+name} placeholder="Search enquiries" value={search} onChange={e => filter(e.target.value)}/>
      <select aria-label={name+' status'} value={status} onChange={e => select(e.target.value)}>
        <option value="">All statuses</option><option>New</option><option>Contacted</option><option>Closed</option>
      </select>
    </div>}
    <div className="board-list">
      {!results.length && <p className="knowledge-empty">{records.length ? 'No matching enquiries.' : 'No '+name.toLowerCase()+' yet.'}</p>}
      {results.map(r => <button className="record" id={'request-'+r.id} key={r.id} onClick={() => open(r.id)}>
        {appointments ? <>
          <span className="tile-icon"><Icon name="calendar"/></span>
          <span><strong>{r.service}</strong><time dateTime={r.preferredAt}>{new Date(r.preferredAt).toLocaleString(undefined,{timeZone:r.timezone,dateStyle:'medium',timeStyle:'short'})} · {r.timezone}</time></span>
        </> : <>
          <span className="monogram">{r.name[0]}</span>
          <span><strong>{r.name}</strong><span className="snippet">{r.question || r.message || 'Callback requested'}</span>
            <time dateTime={r.createdAt}>{new Date(r.createdAt).toLocaleString()}</time></span>
        </>}
        {(!appointments || name === 'History') && <span className="status" data-status={r.status}>{r.status}</span>}
        <Icon name="chevron" size={16}/>
      </button>)}
    </div>
  </section>
}

export function CustomerBoard({ appointments, records, recordId, loading, error, children }) {
  const [tab, setTab] = useState(0)
  const [selected, open] = useState(recordId)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!appointments) return
    const timer = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [appointments])
  if (error) return <div role="alert" className="api-alert">{error}</div>
  if (loading) return <Loading label={appointments ? 'Loading appointment requests' : 'Loading leads'}/>
  const { Pending, Confirmed, history } = appointments ? groupAppointments(records,now) : {}
  const groups = appointments ? [['Requested',Pending],['Accepted',Confirmed]] : [
    ['Answer Queries', records.filter(r => r.type === 'human_handoff')],
    ['Callbacks', records.filter(r => r.type !== 'human_handoff')],
  ]
  const row = records.find(r => r.id === selected)
  return <>
    <div className="board-tabs">{groups.map(([name,items],i) =>
      <button key={name} aria-pressed={i === tab} onClick={() => setTab(i)}>{name} · {items.length}</button>)}</div>
    <div className="board">{groups.map(([name,items],i) =>
      <Column key={name} name={name} records={items} appointments={appointments} active={tab === i} open={open}/>)}</div>
    {appointments && <details className="panel history"><summary>Past, declined and cancelled · {history.length}</summary>
      <Column active name="History" records={history} appointments open={open}/></details>}
    {row && <Drawer title={appointments ? 'Appointment details' : row.type === 'human_handoff' ? 'Answer query' : 'Callback request'} onClose={() => open('')}>{children(row)}</Drawer>}
    {selected && !row && <p role="status">This request is no longer available.</p>}
  </>
}
