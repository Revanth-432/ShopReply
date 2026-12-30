import { ownerFetch as fetch } from './ownerFetch.js'
import { useEffect, useRef, useState } from 'react'

import { titles } from './workspaceData.js'

function OwnerEmailAlerts({ email, csrfToken }) {
  const [state, setState] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/notifications/email', { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        if (!response.ok) throw new Error()
        setState((await response.json()).state)
      })
      .catch(() => { if (!controller.signal.aborted) setError('Could not load alert settings. Reopen notifications to retry.') })
    return () => controller.abort()
  }, [])

  async function update(action) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/notifications/email' + (action ? '/' + action : ''), {
        method: action ? 'POST' : 'DELETE',
        headers: { 'X-CSRF-Token': csrfToken, 'Content-Type': 'application/json' },
        body: action === 'verify' ? JSON.stringify({ code }) : undefined,
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || 'Could not update email alerts.')
      setState(payload.state)
      setCode('')
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  return <details className="owner-alert-settings">
    <summary>Email alerts for Ask a person {state && <span>{{ off: 'Off', pending: 'Verify', enabled: 'On' }[state]}</span>}</summary>
    {!state && !error && <p>Loading settings…</p>}
    {state === 'off' && <p>Receive a generic email for each new conversation. Verify your sign-in address first.</p>}
    {state && <strong>{email}</strong>}
    {state === 'pending' && <form onSubmit={event => { event.preventDefault(); update('verify') }}>
      <label>Verification code (valid for 15 minutes)
        <input inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9]{8}" maxLength={8}
          value={code} onChange={event => setCode(event.target.value)} disabled={busy} />
      </label>
      <button className="save-button" disabled={busy} type="submit">Verify and enable alerts</button>
    </form>}
    {state === 'enabled' && <p role="status">Verified. Alerts are on for new conversations only.</p>}
    {error && <p className="api-alert" role="alert">{error}</p>}
    <div>
      {(state === 'off' || state === 'pending') && <button type="button" disabled={busy} onClick={() => update('code')}>
        {state === 'off' ? 'Send verification code' : 'Resend code'}
      </button>}
      {(state === 'enabled' || state === 'pending') && <button type="button" disabled={busy} onClick={() => update('')}>
        {state === 'enabled' ? 'Turn off alerts' : 'Cancel'}
      </button>}
      {busy && <span role="status">Updating…</span>}
    </div>
  </details>
}

export default function OwnerNotifications({ csrfToken, email, onOpen, onActivity }) {
  const panel = useRef(null)
  const [open, setOpen] = useState(false)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [readError, setReadError] = useState('')
  const [saving, setSaving] = useState('')
  const [revision, setRevision] = useState(0)
  const refresh = () => setRevision(value => value + 1)

  useEffect(() => {
    if (saving) return
    const controller = new AbortController()
    const { signal } = controller
    let busy = false
    async function load() {
      if (busy || document.hidden) return
      busy = true
      try {
        const response = await fetch('/api/notifications', { signal, cache: 'no-store' })
        if (!response.ok) throw new Error()
        const payload = await response.json()
        if (!signal.aborted) {
          setData(payload)
          onActivity(payload.notifications.slice(0,5))
          setError('')
        }
      } catch {
        if (!signal.aborted) setError('Could not load notifications.')
      } finally { busy = false }
    }
    load()
    const timer = setInterval(load, 30000)
    document.addEventListener('visibilitychange', load)
    return () => {
      controller.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', load)
    }
  }, [revision, saving, onActivity])

  async function select(item, open) {
    if (!item.read) {
      setReadError('')
      setSaving(item.id)
      try {
        const response = await fetch(`/api/notifications/${item.id}/read`, {
          method: 'PATCH', headers: { 'X-CSRF-Token': csrfToken },
        })
        if (!response.ok) throw new Error()
        setData(current => ({
          unreadCount: current.unreadCount - 1,
          notifications: current.notifications.map(row => row.id === item.id ? { ...row, read: true } : row),
        }))
      } catch {
        setReadError('Could not mark this notification as read. Please try again.')
        return
      } finally { setSaving('') }
    }
    if (open && panel.current?.open) {
      panel.current.close()
      onOpen(item)
    }
  }

  const count = data?.unreadCount
  return <>
    <button type="button" className="notification-bell" aria-haspopup="dialog"
      aria-label={data ? `Notifications, ${count} unread` : 'Notifications'}
      onClick={() => { setReadError(''); setOpen(true); panel.current.showModal(); refresh() }}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 9a6 6 0 0 0-12 0c0 5-2 6-2 8h16c0-2-2-3-2-8M10 21h4M12 2v1" />
      </svg>
      {count > 0 && <span>{count}</span>}
    </button>
    <dialog className="notification-panel" ref={panel} aria-labelledby="notification-title" onClick={event => { if (event.target === panel.current) {
      const box = panel.current.getBoundingClientRect()
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) panel.current.close()
    } }} onClose={() => setOpen(false)}>
      <header>
        <h2 id="notification-title">Notifications</h2>
        <button type="button" onClick={() => panel.current.close()}>Close</button>
      </header>
      {open && <OwnerEmailAlerts csrfToken={csrfToken} email={email} />}
      {error && <p role="alert">{error} <button type="button" onClick={refresh}>Refresh</button></p>}
      {readError && <p role="alert">{readError}</p>}
      {!data && !error && <p role="status">Loading notifications…</p>}
      {data?.notifications.length === 0 && <p>No notifications yet.</p>}
      {data?.notifications.map(item => <div key={item.id} className="notification-row" data-unread={!item.read}>
        <button type="button" disabled={!!saving} onClick={() => select(item, true)}>
          {titles[item.kind]}
          <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time>
        </button>
        {!item.read && <button type="button" disabled={!!saving} onClick={() => select(item, false)}>
          {saving === item.id ? 'Saving…' : 'Mark read'}
        </button>}
      </div>)}
    </dialog>
  </>
}
