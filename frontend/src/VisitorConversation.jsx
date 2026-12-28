import { useEffect, useRef, useState } from 'react'

export function VisitorConversation({ widgetId, conversation }) {
  const messageIdempotencyKey = useRef('')
  const [conversationMessages, setConversationMessages] = useState([])
  const [conversationLoading, setConversationLoading] = useState(true)
  const [conversationSending, setConversationSending] = useState(false)
  const [conversationText, setConversationText] = useState('')
  const [conversationError, setConversationError] = useState('')
  const url = `/api/public/widgets/${widgetId}/conversations/${conversation.id}`
  const token = conversation.token
  const [revision, setRevision] = useState(0)
  const [verification, setVerification] = useState(null)
  const [mailFailed, setMailFailed] = useState(conversation.verification === 'failed')
  const [resending, setResending] = useState(false)

  useEffect(() => {
    if (!verification?.retryAfter || !verification.remaining) return
    const timer = setTimeout(() => setVerification(current => current === verification
      ? { ...current, retryAfter: current.retryAfter - 1 } : current), 1000)
    return () => clearTimeout(timer)
  }, [verification])

  async function resend() {
    if (resending || conversationLoading) return
    setResending(true)
    setConversationError('')
    try {
      const response = await fetch(url + '/resend-verification', {
        method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
        headers: { 'X-Conversation-Token': token },
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok || !payload.verification) throw Error(payload.error || 'Could not resend. Refresh the conversation and try again.')
      setVerification(payload.verification)
      setMailFailed(['failed', 'unavailable'].includes(payload.verification.state))
    } catch (error) {
      setConversationError(error.message)
    } finally {
      setResending(false)
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    fetch(url, {
      signal, credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
      headers: { 'X-Conversation-Token': token },
    }).then(async response => {
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || 'Could not refresh the conversation.')
      if (!signal.aborted) {
        setConversationMessages(payload.messages || [])
        setVerification(payload.verification || null)
      }
    }).catch(error => {
      if (!signal.aborted) setConversationError(error.message)
    }).finally(() => {
      if (!signal.aborted) setConversationLoading(false)
    })
    return () => controller.abort()
  }, [url, token, revision])

  async function submitConversationMessage(event) {
    event.preventDefault()
    const text = conversationText.trim()
    if (!text || conversationSending || !conversation) return
    if (!messageIdempotencyKey.current) messageIdempotencyKey.current = crypto.randomUUID()
    setConversationSending(true)
    setConversationError('')
    try {
      const response = await fetch(`${url}/messages`, {
        method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json', 'X-Conversation-Token': conversation.token, 'Idempotency-Key': messageIdempotencyKey.current },
        body: JSON.stringify({ text }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || 'Could not send your message.')
      setConversationMessages(payload.messages || [])
      setConversationText('')
      messageIdempotencyKey.current = ''
    } catch (sendError) {
      setConversationError(sendError.message)
    } finally {
      setConversationSending(false)
    }
  }

  return <section className="visitor-conversation" aria-label="Conversation with the shop">
    <div className="visitor-conversation-heading"><strong>Conversation with the shop</strong><button type="button" onClick={() => { setConversationLoading(true); setConversationError(''); setRevision(value => value + 1) }} disabled={conversationLoading || conversationSending || resending}>{conversationLoading ? 'Refreshing…' : 'Refresh'}</button></div>
    {verification && <aside className="reply-email-note">
      <div role="status">{verification.state === 'verified'
        ? 'Email confirmed. Future shop replies will also be emailed.'
        : verification.state === 'refresh' ? 'Refresh this conversation to check your email status.'
        : mailFailed ? 'We couldn’t send a verification email. You can still chat here.'
        : verification.state === 'expired' ? 'Your verification link expired.'
        : 'Check your inbox and spam folder. Confirm the latest link within 15 minutes, then refresh here.'}</div>
      {!['verified', 'refresh'].includes(verification.state) && (verification.remaining
        ? <button type="button" disabled={resending || conversationLoading || verification.retryAfter > 0} onClick={resend}>
          {resending ? 'Sending…' : verification.retryAfter ? 'Resend in ' + verification.retryAfter + 's' : 'Resend verification email'}
        </button>
        : <small>Resend limit reached. You can still chat here.</small>)}
    </aside>}
    {conversationError && <p className="public-callback-error" role="alert">{conversationError}</p>}
    <div className="visitor-conversation-messages" aria-live="polite">{conversationMessages.map((message) => <div className={`visitor-conversation-message ${message.sender}`} key={message.id}><span>{message.sender === 'owner' ? 'Shop' : 'You'}</span><p>{message.text}</p></div>)}{conversationLoading && conversationMessages.length === 0 && <p className="widget-note">Loading conversation…</p>}</div>
    {conversationMessages.length > 0 && <form className="visitor-conversation-form" onSubmit={submitConversationMessage}><label className="visually-hidden" htmlFor="visitor-reply">Your reply</label><textarea id="visitor-reply" maxLength={2000} rows={2} value={conversationText} onChange={(event) => setConversationText(event.target.value)} placeholder="Write a reply…" disabled={conversationSending} /><button type="submit" disabled={!conversationText.trim() || conversationSending || conversationLoading}>{conversationSending ? 'Sending…' : 'Send'}</button></form>}
  </section>
}

export function EmailPage({ verify, fragment }) {
  const [state, setState] = useState('ready')
  const match = /^([a-f0-9]{32})\.([a-f0-9]{24})\.([a-f0-9]{64})$/.exec(fragment)
  const [, widgetId, id, token] = match || []

  async function confirm() {
    setState('busy')
    try {
      const response = await fetch(`/api/public/widgets/${widgetId}/conversations/${id}/verify-email`, {
        method: 'POST', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
        headers: { 'X-Conversation-Token': token },
      })
      setState(response.ok ? 'verified' : response.status === 404 ? 'invalid' : 'error')
    } catch { setState('error') }
  }

  return <main className="email-conversation">
    <h1>{verify ? 'Confirm email for replies' : 'Private conversation'}</h1>
    {!match || state === 'invalid' ? <p role="alert">Invalid or expired link. Open the original link from your email.</p>
      : !verify ? <VisitorConversation widgetId={widgetId} conversation={{ id, token }} />
      : state === 'verified' ? <p role="status">Email confirmed. You’ll receive future replies for this conversation.</p>
      : <>
        <p>Confirm only if you requested shop replies for this conversation. Anyone with a reply link can read and respond.</p>
        {state === 'error' && <p role="alert">Could not confirm your email. Try again later.</p>}
        <button className="save-button" disabled={state === 'busy'} onClick={confirm}>Confirm email</button>
      </>}
  </main>
}
