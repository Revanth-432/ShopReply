import { ownerFetch as fetch } from './ownerFetch.js'
import { useState } from 'react'

function FollowUpDraft({ initialText, onDiscard }) {
  const [draft, setDraft] = useState(initialText)
  const [feedback, setFeedback] = useState('')

  async function copy() {
    try {
      await navigator.clipboard.writeText(draft)
      setFeedback('Copied')
    } catch {
      setFeedback('Could not copy automatically. Select the draft and copy it manually.')
    }
  }

  return <div className="owner-conversation-form">
    <div className="lead-heading"><h3>Follow-up draft</h3><span className="status">Not sent</span></div>
    <textarea aria-label="Follow-up draft" value={draft} rows={4}
      onChange={event => { setDraft(event.target.value); setFeedback('') }} />
    <div className="knowledge-source-actions">
      <button className="save-button" type="button" disabled={!draft.trim()} onClick={copy}>Copy</button>
      <button type="button" onClick={onDiscard}>Discard</button>
      <span className="widget-note" role="status">{feedback}</span>
    </div>
  </div>
}

export default function LeadReview({ leadId, csrfToken }) {
  const [phase, setPhase] = useState('closed')
  const [text, setText] = useState('')
  const [approved, setApproved] = useState(false)
  const [error, setError] = useState('')
  const [suggestion, setSuggestion] = useState(null)
  const [drafting, setDrafting] = useState(false)
  const [draft, setDraft] = useState(null)
  const sending = phase === 'sending'

  function close() {
    setDraft(null)
    setSuggestion(null)
    setApproved(false)
    setError('')
    setText('')
    setPhase('closed')
  }

  async function review(event) {
    event?.preventDefault()
    const generate = Boolean(event)
    if (generate && (!approved || !text.trim() || sending)) return
    setError('')
    setPhase(generate ? 'sending' : 'loading')
    try {
      const endpoint = generate && drafting ? '/follow-up' : '/review'
      const response = await fetch('/api/leads/' + leadId + endpoint, generate ? {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ approved, excerpt: text.trim() }),
      } : {})
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error || 'Could not review this lead.')
      if (generate && drafting && data.draft !== null) {
        if (typeof data.draft !== 'string' || !data.draft.trim()) throw new Error('Could not generate a draft. Please try again.')
        setDraft(data.draft)
        setPhase('draft')
        return
      }
      if (generate) {
        setSuggestion(data.suggestion)
        setPhase('result')
      } else {
        setText(data.excerpt)
        setApproved(false)
        setSuggestion(null)
        setPhase(data.excerpt.replaceAll('[redacted]', '').match(/\p{L}/u) ? 'review' : 'result')
      }
    } catch (err) {
      setPhase(generate ? 'review' : 'closed')
      setError(err.message)
    }
  }

  return <div className="lead-review">
    {phase === 'closed' && <div className="knowledge-source-actions">
      <button type="button" onClick={() => { setDrafting(false); review() }}>Review lead</button>
      <button type="button" onClick={() => { setDrafting(true); review() }}>Draft follow-up</button>
    </div>}
    {phase === 'loading' && <p role="status">Preparing excerpt…</p>}
    {error && <p className="api-alert" role="alert">{error}</p>}
    {(phase === 'review' || sending) && <form className="owner-conversation-form" onSubmit={review}>
      <label htmlFor={'review-' + leadId}>{drafting ? 'Review excerpt for follow-up' : 'Review callback excerpt'}</label>
      <p className="widget-note">Only this excerpt goes to Gemini. Replace any remaining names, contact details or private information with [redacted].</p>
      <textarea id={'review-' + leadId} rows={3} required maxLength={240} disabled={sending} value={text}
        onChange={event => { setText(event.target.value); setApproved(false); setError('') }} />
      <label className="catalogue-publish"><input type="checkbox" required disabled={sending} checked={approved}
        onChange={event => setApproved(event.target.checked)} /> I removed private details and approve sending this excerpt to Gemini.</label>
      <div className="knowledge-source-actions">
        <button className="save-button" disabled={sending || !approved || !text.trim()}>{sending ? 'Generating…' : drafting ? 'Generate draft' : 'Generate suggestion'}</button>
        <button type="button" disabled={sending} onClick={close}>Cancel</button>
      </div>
    </form>}
    {phase === 'draft' && <FollowUpDraft initialText={draft} onDiscard={close} />}
    {phase === 'result' && <div className="summary-result" role="status">
      {suggestion ? <>
        <div><h3>Suggested category</h3>{suggestion.category}</div>
        <p className="widget-note">Based on “{suggestion.evidence}”</p>
        <div><h3>Missing details</h3>{suggestion.missing.join(', ') || 'None identified in this excerpt.'}</div>
        <div><h3>Suggested next step</h3>{suggestion.nextStep}</div>
      </> : <p>{drafting ? 'There isn’t enough information to draft a follow-up.' : 'There isn’t enough information in this message to suggest a next step.'}</p>}
      <div><button type="button" onClick={close}>Close review</button></div>
    </div>}
  </div>
}
