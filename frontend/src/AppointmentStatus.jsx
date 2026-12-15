import { useEffect, useState } from 'react'

export function AppointmentReceipt({ link }) {
  const [copyState, setCopyState] = useState('')

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link)
      setCopyState('copied')
    } catch {
      // Cross-origin iframes may not have clipboard permission.
      setCopyState('manual')
    }
  }

  return (
    <div className="appointment-receipt">
      <p className="public-callback-success" role="status">Request sent. Your appointment isn’t confirmed yet.</p>
      <div>
        <a href={link} target="_blank" rel="noopener noreferrer">Check appointment status</a>
        <button type="button" onClick={copyLink}>{copyState === 'copied' ? 'Copied' : 'Copy link'}</button>
      </div>
      {copyState === 'manual' && <label>Copy this link manually
        <input readOnly value={link} onFocus={(event) => event.target.select()} />
      </label>}
      <p className="widget-note">Save this link privately. Anyone with it can check this request.</p>
    </div>
  )
}

const invalidLink = 'This appointment status link is invalid or unavailable.'

function StatusDetails({ item }) {
  const when = new Intl.DateTimeFormat(undefined, {
    timeZone: item.timezone, dateStyle: 'long', timeStyle: 'short',
  }).format(new Date(item.preferredAt))
  return (
    <>
      <h2>{item.shopName}</h2>
      <dl>
        <dt>Service</dt><dd>{item.service}</dd>
        <dt>Requested time</dt><dd><time dateTime={item.preferredAt}>{when}</time> · {item.timezone}</dd>
      </dl>
      <div role="status">
        <span className="status" data-status={item.status}>{item.status}</span>
        {item.status === 'Pending' && <p>The shop hasn’t confirmed your request yet. No slot is reserved.</p>}
        {item.status === 'Confirmed' && <p>{item.slotReserved
          ? 'The shop confirmed your appointment and reserved this slot.'
          : 'The shop accepted your request. No slot is reserved in ShopReply.'}</p>}
        {item.status === 'Declined' && <p>The shop declined your request.</p>}
      </div>
    </>
  )
}

export default function AppointmentStatus() {
  const [result, setResult] = useState(null)

  useEffect(() => {
    let controller
    async function checkStatus() {
      controller?.abort()
      const match = window.location.hash.match(/^#([a-f0-9]{32})\.([a-f0-9]{64})$/)
      if (!match) return setResult({ error: invalidLink })
      controller = new AbortController()
      const { signal } = controller
      setResult(null)
      try {
        const response = await fetch('/api/public/appointment-status', {
          method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
          redirect: 'error', signal, headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ widgetId: match[1], token: match[2] }),
        })
        if (signal.aborted) return
        if (response.status === 404) return setResult({ error: invalidLink })
        if (response.status === 429) return setResult({ error: 'Too many status checks. Try again in a minute.' })
        if (!response.ok) throw new Error()
        const item = await response.json()
        if (!signal.aborted) setResult({ item })
      } catch {
        if (!signal.aborted) setResult({ error: 'Could not check your appointment. Refresh to try again.' })
      }
    }
    function onPageShow(event) {
      if (event.persisted) checkStatus()
    }
    checkStatus()
    window.addEventListener('hashchange', checkStatus)
    window.addEventListener('pageshow', onPageShow)
    return () => {
      controller?.abort()
      window.removeEventListener('hashchange', checkStatus)
      window.removeEventListener('pageshow', onPageShow)
    }
  }, [])

  return (
    <main className="auth-screen">
      <section className="auth-card appointment-status">
        <h1>Appointment status</h1>
        {!result && <p role="status">Checking your request…</p>}
        {result?.error && <p className="api-alert" role="alert">{result.error}</p>}
        {result?.item && <StatusDetails item={result.item} />}
      </section>
    </main>
  )
}
