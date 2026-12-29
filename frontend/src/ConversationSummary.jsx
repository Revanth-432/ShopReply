import { ownerFetch as fetch } from './ownerFetch.js'
import { useState } from 'react'

const sections = [
  ['customerRequest', 'Customer request'],
  ['shopResponse', 'What the shop has already said'],
  ['stillOpen', 'Still open'],
]

export default function ConversationSummary({ conversationId, csrfToken, disabled }) {
  const [excerpt, setExcerpt] = useState(null)
  const [approved, setApproved] = useState(false)
  const [summary, setSummary] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const endpoint = `/api/conversations/${conversationId}`

  async function openReview() {
    setBusy('loading')
    setError('')
    setApproved(false)
    setSummary(null)
    try {
      const response = await fetch(`${endpoint}/summary-excerpt`)
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || 'Could not prepare the conversation excerpt.')
      if (!payload.excerpt?.length) throw new Error('There are no messages to summarize.')
      setExcerpt(payload.excerpt)
    } catch (reviewError) {
      setError(reviewError.message)
    } finally {
      setBusy('')
    }
  }

  async function submit(event) {
    event.preventDefault()
    const messages = excerpt.filter(({ text }) => text.trim()).map(({ id, text }) => ({ id, text: text.trim() }))
    if (!approved || !messages.length || busy) return
    setBusy('sending')
    setError('')
    try {
      const response = await fetch(`${endpoint}/summary`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ approved: true, messages }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok || !payload.summary) throw new Error(payload.error || 'Could not generate a verified summary.')
      setSummary(payload.summary)
      setExcerpt(null)
      setApproved(false)
    } catch (summaryError) {
      setError(summaryError.message)
    } finally {
      setBusy('')
    }
  }

  return <section className="owner-summary" aria-label="Conversation summary">
    <h2>Conversation summary</h2>
    {!excerpt && !summary && <p className="widget-note">Review the excerpt before sending it to Gemini.</p>}
    {!excerpt && <button type="button" className="lead-next-action" onClick={openReview} disabled={disabled || Boolean(busy)}>{busy === 'loading' ? 'Preparing excerpt…' : 'Summarize conversation'}</button>}
    {error && <p className="api-alert" role="alert">{error}</p>}
    {excerpt && <form className="owner-conversation-form" onSubmit={submit} aria-label="Review excerpt for summary">
      <p className="widget-note" id="summary-review-hint">Only the excerpt below will go to Gemini. Replace any remaining private details with [redacted], or clear a message to leave it out.</p>
      {excerpt.map((message, index) => <div className="summary-excerpt-message" key={message.id}>
        <label htmlFor={`summary-message-${message.id}`}>{message.sender === 'owner' ? 'Shop' : 'Customer'} excerpt {index + 1}</label>
        <textarea id={`summary-message-${message.id}`} aria-describedby="summary-review-hint" rows={2} maxLength={240}
          value={message.text} disabled={Boolean(busy)} onChange={(event) => {
            const text = event.target.value
            setExcerpt((current) => current.map((item) => item.id === message.id ? { ...item, text } : item))
            setApproved(false)
          }} />
      </div>)}
      <label className="catalogue-publish"><input type="checkbox" required checked={approved} disabled={Boolean(busy)} onChange={(event) => setApproved(event.target.checked)} /> I reviewed the excerpt and approve sending it to Gemini.</label>
      <div className="knowledge-source-actions">
        <button type="submit" className="save-button" disabled={!approved || !excerpt.some(({ text }) => text.trim()) || Boolean(busy)}>{busy === 'sending' ? 'Summarizing…' : 'Send excerpt for summary'}</button>
        <button type="button" className="lead-conversation-link" disabled={Boolean(busy)} onClick={() => { setExcerpt(null); setApproved(false); setError('') }}>Cancel</button>
      </div>
    </form>}
    {summary && <div className="summary-result" role="status">
      <p className="widget-note">Based on the reviewed excerpt.</p>
      {sections.map(([field, title]) => <div key={field}>
        <h3>{title}</h3>
        {summary[field].length ? <ul>{summary[field].map((text, index) => <li key={index}>{text}</li>)}</ul> : <p>Nothing identified in the reviewed excerpt.</p>}
      </div>)}
    </div>}
  </section>
}
