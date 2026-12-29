import { ownerFetch as fetch } from './ownerFetch.js'
import { useEffect, useRef, useState } from 'react'

async function gapsRequest(path, options) {
  const response = await fetch(`/api/knowledge-gaps${path}`, options)
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(payload.error || 'Could not complete the knowledge gap request.')
  return payload
}

export function KnowledgeGapReview({ offer, csrfToken, onCancel, onSaved }) {
  const [question, setQuestion] = useState(offer.question)
  const [reviewed, setReviewed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submitting = useRef(false)

  async function save(event) {
    event.preventDefault()
    if (!reviewed || !question.trim() || submitting.current) return
    submitting.current = true
    setBusy(true)
    setError('')
    try {
      await gapsRequest('', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ question, reviewed, offer: offer.token }),
      })
      onSaved()
    } catch (saveError) {
      setError(saveError.message)
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  return (
    <div className="assisted-handoff">
      <form className="knowledge-form catalogue-form" onSubmit={save} aria-label="Review knowledge gap">
        <label htmlFor="reviewed-gap-question">Reviewed question</label>
        <textarea id="reviewed-gap-question" required maxLength={500} rows={3} value={question} disabled={busy}
          aria-describedby="gap-privacy-hint" onChange={(event) => { setQuestion(event.target.value); setReviewed(false) }} />
        <p className="widget-note" id="gap-privacy-hint">Remove names, phone numbers, email addresses, and order details. Save only the question the shop should answer.</p>
        <label className="catalogue-publish"><input type="checkbox" required checked={reviewed} disabled={busy} onChange={(event) => setReviewed(event.target.checked)} /> I removed private details.</label>
        {error && <div className="api-alert" role="alert">{error}</div>}
        <div className="knowledge-source-actions">
          <button className="save-button" type="submit" disabled={busy || !reviewed || !question.trim()}>{busy ? 'Saving…' : 'Save knowledge gap'}</button>
          <button className="lead-conversation-link" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
        </div>
      </form>
    </div>
  )
}

export default function KnowledgeGapsPage({ csrfToken }) {
  const [gaps, setGaps] = useState(null)
  const [savingId, setSavingId] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    gapsRequest('', { signal: controller.signal })
      .then((payload) => { if (!controller.signal.aborted) setGaps(payload.gaps) })
      .catch((loadError) => { if (!controller.signal.aborted) setError(loadError.message) })
    return () => controller.abort()
  }, [])

  async function resolve(gapId) {
    setSavingId(gapId)
    setError('')
    try {
      const { gap } = await gapsRequest(`/${gapId}/resolve`, { method: 'PATCH', headers: { 'X-CSRF-Token': csrfToken } })
      setGaps((current) => current.map((item) => item.id === gap.id ? gap : item))
    } catch (saveError) {
      setError(saveError.message)
    } finally {
      setSavingId(null)
    }
  }

  return (
    <section className="setup-panel leads-panel" aria-label="Reviewed knowledge gaps">
      {error && <div className="api-alert" role="alert">{error}</div>}
      {!gaps ? !error && <p className="knowledge-empty">Loading knowledge gaps…</p> : gaps.length === 0 ? (
        <p className="knowledge-empty">No knowledge gaps flagged yet.</p>
      ) : (
        <div className="leads-list">{gaps.map((gap) => (
          <article className="lead-card" key={gap.id}>
            <div className="lead-heading"><h3>{gap.question}</h3><span className="status" data-status={gap.status}>{gap.status}</span></div>
            <p>Flagged {gap.count} {gap.count === 1 ? 'time' : 'times'}</p>
            <p>Last seen <time dateTime={gap.lastSeenAt}>{new Date(gap.lastSeenAt).toLocaleString()}</time></p>
            {gap.status === 'Open' && <button type="button" className="lead-conversation-link" disabled={Boolean(savingId)} onClick={() => resolve(gap.id)}>{savingId === gap.id ? 'Saving…' : 'Mark resolved'}</button>}
          </article>
        ))}</div>
      )}
    </section>
  )
}
