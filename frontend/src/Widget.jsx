import { useEffect, useRef, useState } from 'react'
import AppointmentRequestForm from './AppointmentRequestForm.jsx'
import { AppointmentReceipt } from './AppointmentStatus.jsx'
import ContactRequestForm from './ContactRequestForm.jsx'
import './widget.css'

export default function Widget({ widgetId }) {
  const [shopName, setShopName] = useState('')
  const [question, setQuestion] = useState('')
  const [messages, setMessages] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [isSending, setIsSending] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const [error, setError] = useState('')
  const [callbackEnabled, setCallbackEnabled] = useState(false)
  const [appointmentEnabled, setAppointmentEnabled] = useState(false)
  const [appointmentAvailability, setAppointmentAvailability] = useState(false)
  const [availabilityServiceName, setAvailabilityServiceName] = useState('')
  const [shopTimezone, setShopTimezone] = useState('')
  const [showCallbackForm, setShowCallbackForm] = useState(false)
  const [callbackName, setCallbackName] = useState('')
  const [callbackPhone, setCallbackPhone] = useState('')
  const [callbackMessage, setCallbackMessage] = useState('')
  const [callbackConsent, setCallbackConsent] = useState(false)
  const [callbackState, setCallbackState] = useState('')
  const [callbackError, setCallbackError] = useState('')
  const [callbackBusy, setCallbackBusy] = useState(false)
  const [handoffMode, setHandoffMode] = useState(false)
  const [handoffQuestion, setHandoffQuestion] = useState('')
  const idempotencyKey = useRef('')
  const handoffToken = useRef('')
  const messageIdempotencyKey = useRef('')
  const [conversation, setConversation] = useState(null)
  const [conversationMessages, setConversationMessages] = useState([])
  const [conversationLoading, setConversationLoading] = useState(false)
  const [conversationSending, setConversationSending] = useState(false)
  const [conversationText, setConversationText] = useState('')
  const [conversationError, setConversationError] = useState('')
  const appointmentAttempt = useRef(null)
  const [showAppointmentForm, setShowAppointmentForm] = useState(false)
  const [appointmentService, setAppointmentService] = useState('')
  const [appointmentDate, setAppointmentDate] = useState('')
  const [appointmentTime, setAppointmentTime] = useState('')
  const [appointmentSlot, setAppointmentSlot] = useState('')
  const [availableSlots, setAvailableSlots] = useState([])
  const [slotsLoading, setSlotsLoading] = useState(false)
  const [appointmentName, setAppointmentName] = useState('')
  const [appointmentPhone, setAppointmentPhone] = useState('')
  const [appointmentConsent, setAppointmentConsent] = useState(false)
  const [appointmentError, setAppointmentError] = useState('')
  const [statusLink, setStatusLink] = useState('')
  const [appointmentBusy, setAppointmentBusy] = useState(false)

  async function loadConversation(target = conversation) {
    if (!target) return
    setConversationLoading(true)
    setConversationError('')
    try {
      const response = await fetch(`/api/public/widgets/${widgetId}/conversations/${target.id}`, {
        credentials: 'omit',
        headers: { 'X-Conversation-Token': target.token },
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || 'Could not refresh the conversation.')
      setConversationMessages(payload.messages || [])
    } catch (loadError) {
      setConversationError(loadError.message)
    } finally {
      setConversationLoading(false)
    }
  }

  function newVisitorToken() {
    const bytes = new Uint8Array(32)
    crypto.getRandomValues(bytes)
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  }

  useEffect(() => {
    const controller = new AbortController()
    async function loadWidget() {
      try {
        if (!widgetId) throw new Error('This chat is unavailable right now.')
        const response = await fetch(`/api/public/widgets/${widgetId}`, {
          credentials: 'omit',
          signal: controller.signal,
        })
        const payload = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(payload.error || 'This chat is unavailable right now.')
        setShopName(payload.shopName)
        setCallbackEnabled(Boolean(payload.callbackRequestsEnabled))
        setAppointmentEnabled(Boolean(payload.appointmentRequestsEnabled))
        setAppointmentAvailability(Boolean(payload.availabilityEnabled))
        setAvailabilityServiceName(payload.availabilityEnabled ? payload.availabilityServiceName || '' : '')
        setShopTimezone(payload.timezone || '')
        setMessages([{ role: 'assistant', text: `Hi! I’m the ${payload.shopName} assistant. How can I help?` }])
      } catch (loadError) {
        if (loadError.name === 'AbortError') return
        setUnavailable(true)
        setError(loadError.message)
      } finally {
        if (!controller.signal.aborted) setIsLoading(false)
      }
    }
    loadWidget()
    return () => controller.abort()
  }, [widgetId])

  useEffect(() => {
    if (!showAppointmentForm || !appointmentAvailability || !appointmentDate) {
      setAvailableSlots([])
      return undefined
    }
    const controller = new AbortController()
    async function loadSlots() {
      setSlotsLoading(true)
      setAppointmentError('')
      try {
        const response = await fetch(`/api/public/widgets/${widgetId}/availability?date=${encodeURIComponent(appointmentDate)}`, { credentials: 'omit', signal: controller.signal })
        const payload = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(payload.error || 'Could not load available times.')
        setAvailableSlots(payload.slots || [])
      } catch (slotError) {
        if (slotError.name !== 'AbortError') setAppointmentError(slotError.message)
      } finally {
        if (!controller.signal.aborted) setSlotsLoading(false)
      }
    }
    loadSlots()
    return () => controller.abort()
  }, [appointmentDate, appointmentAvailability, showAppointmentForm, widgetId])

  async function sendQuestion(event) {
    event.preventDefault()
    const submitted = question.trim()
    if (!submitted || isSending || unavailable) return
    setMessages((current) => [...current, { role: 'user', text: submitted }])
    setQuestion('')
    setIsSending(true)
    try {
      const response = await fetch(`/api/public/widgets/${widgetId}/chat`, {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: submitted }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || 'This chat is unavailable right now.')
      setShopName(payload.shopName)
      setMessages((current) => [...current, { role: 'assistant', text: payload.answer, ...(payload.answer === 'I don’t have that information yet.' ? { handoffQuestion: submitted } : {}) }])
    } catch (sendError) {
      if (sendError.message.includes('unavailable')) setUnavailable(true)
      setError(sendError.message)
      setMessages((current) => [...current, { role: 'assistant', text: sendError.message }])
    } finally {
      setIsSending(false)
    }
  }

  async function submitCallback(event) {
    event.preventDefault()
    if (callbackBusy) return
    if (!idempotencyKey.current) idempotencyKey.current = crypto.randomUUID()
    if (handoffMode && !handoffToken.current) handoffToken.current = newVisitorToken()
    setCallbackBusy(true)
    setCallbackError('')
    try {
      const response = await fetch(`/api/public/widgets/${widgetId}/callback-requests`, {
        method: 'POST', credentials: 'omit',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey.current },
        body: JSON.stringify({ name: callbackName, phone: callbackPhone, message: callbackMessage, consent: callbackConsent, ...(handoffMode ? { type: 'human_handoff', question: handoffQuestion, conversationToken: handoffToken.current } : {}) }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || 'Could not submit your request.')
      setCallbackState(handoffMode ? 'Your request was sent to the shop.' : 'Your callback request was sent to the shop.')
      if (handoffMode && payload.conversationId) {
        const acceptedConversation = { id: payload.conversationId, token: handoffToken.current }
        setConversation(acceptedConversation)
        setConversationMessages([])
        loadConversation(acceptedConversation)
      }
      setCallbackName(''); setCallbackPhone(''); setCallbackMessage(''); setCallbackConsent(false)
      setShowCallbackForm(false)
      setHandoffMode(false)
      setHandoffQuestion('')
      idempotencyKey.current = ''
      handoffToken.current = ''
    } catch (submitError) {
      setCallbackError(submitError.message)
    } finally {
      setCallbackBusy(false)
    }
  }

  async function submitConversationMessage(event) {
    event.preventDefault()
    const text = conversationText.trim()
    if (!text || conversationSending || !conversation) return
    if (!messageIdempotencyKey.current) messageIdempotencyKey.current = crypto.randomUUID()
    setConversationSending(true)
    setConversationError('')
    try {
      const response = await fetch(`/api/public/widgets/${widgetId}/conversations/${conversation.id}/messages`, {
        method: 'POST', credentials: 'omit',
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

  async function submitAppointment(event) {
    event.preventDefault()
    if (appointmentBusy) return
    // Keep both values across retries, including a lost success response.
    appointmentAttempt.current ??= { key: crypto.randomUUID(), statusToken: newVisitorToken() }
    const { key, statusToken } = appointmentAttempt.current
    setAppointmentBusy(true)
    setAppointmentError('')
    try {
      const response = await fetch(`/api/public/widgets/${widgetId}/appointment-requests`, {
        method: 'POST', credentials: 'omit',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
        body: JSON.stringify({ service: appointmentAvailability ? availabilityServiceName : appointmentService, date: appointmentDate, time: appointmentTime, ...(appointmentAvailability ? { slotStart: appointmentSlot } : {}), name: appointmentName, phone: appointmentPhone, consent: appointmentConsent, statusToken }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok || payload.success !== true) throw new Error(payload.error || 'Could not send your appointment request.')
      setStatusLink(`${window.location.origin}/appointment-status#${widgetId}.${statusToken}`)
      setShowAppointmentForm(false)
      setAppointmentService(''); setAppointmentDate(''); setAppointmentTime(''); setAppointmentSlot(''); setAppointmentName(''); setAppointmentPhone(''); setAppointmentConsent(false)
      appointmentAttempt.current = null
    } catch (submitError) {
      setAppointmentError(submitError.message)
    } finally {
      setAppointmentBusy(false)
    }
  }

  return (
    <main className="public-widget-page">
      <section className="public-chat" aria-label="ShopReply public chat widget">
        <header className="public-chat-header">
          <span className="public-chat-avatar" aria-hidden="true">{shopName ? shopName.slice(0, 1).toUpperCase() : 'S'}</span>
          <span className="public-chat-name"><strong>{isLoading ? 'ShopReply' : shopName || 'ShopReply'}</strong><small><i /> {unavailable ? 'Unavailable' : 'Here to help'}</small></span>
        </header>
        {unavailable ? <div className="public-chat-state" role="status">{error || 'This chat is unavailable right now.'}</div> : <>
          <div className="public-chat-messages" aria-live="polite">
            {isLoading && <p className="public-chat-state">Loading chat…</p>}
            {messages.map((message, index) => <div className={`public-message ${message.role}`} key={`${index}-${message.role}`}><p>{message.text}</p>{callbackEnabled && message.handoffQuestion && !conversation && <button className="public-callback-trigger" type="button" onClick={() => { setCallbackState(''); setCallbackError(''); idempotencyKey.current = ''; handoffToken.current = ''; setHandoffMode(true); setHandoffQuestion(message.handoffQuestion); setShowCallbackForm(true) }}>Ask a person</button>}</div>)}
            {isSending && <div className="public-message assistant"><p>Thinking…</p></div>}
          </div>
          {callbackEnabled && <div className="public-callback-area">
            {callbackState && <p className="public-callback-success" role="status">{callbackState}</p>}
            {conversation && <section className="visitor-conversation" aria-label="Conversation with the shop">
              <div className="visitor-conversation-heading"><strong>Conversation with the shop</strong><button type="button" onClick={() => loadConversation()} disabled={conversationLoading}>{conversationLoading ? 'Refreshing…' : 'Refresh'}</button></div>
              {conversationError && <p className="public-callback-error" role="alert">{conversationError}</p>}
              <div className="visitor-conversation-messages" aria-live="polite">{conversationMessages.map((message) => <div className={`visitor-conversation-message ${message.sender}`} key={message.id}><span>{message.sender === 'owner' ? 'Shop' : 'You'}</span><p>{message.text}</p></div>)}{conversationLoading && conversationMessages.length === 0 && <p className="widget-note">Loading conversation…</p>}</div>
              <form className="visitor-conversation-form" onSubmit={submitConversationMessage}><label className="visually-hidden" htmlFor="visitor-reply">Your reply</label><textarea id="visitor-reply" maxLength={2000} rows={2} value={conversationText} onChange={(event) => setConversationText(event.target.value)} placeholder="Write a reply…" disabled={conversationSending} /><button type="submit" disabled={!conversationText.trim() || conversationSending}>{conversationSending ? 'Sending…' : 'Send'}</button></form>
            </section>}
            {!showCallbackForm ? <button className="public-callback-trigger" type="button" onClick={() => { setCallbackState(''); setCallbackError(''); idempotencyKey.current = ''; handoffToken.current = ''; setHandoffMode(false); setShowCallbackForm(true) }}>Request a callback</button> : <ContactRequestForm
              handoff={handoffMode} busy={callbackBusy} error={callbackError} onSubmit={submitCallback}
              fields={{
                name: { value: callbackName, set: setCallbackName }, phone: { value: callbackPhone, set: setCallbackPhone },
                question: { value: handoffQuestion, set: setHandoffQuestion }, message: { value: callbackMessage, set: setCallbackMessage },
                consent: { value: callbackConsent, set: setCallbackConsent },
              }}
              onCancel={() => { setShowCallbackForm(false); setHandoffMode(false); setCallbackError(''); idempotencyKey.current = ''; handoffToken.current = '' }} />}
          </div>}
          {appointmentEnabled && <div className="public-callback-area">
            {statusLink && <AppointmentReceipt link={statusLink} />}
            {!showAppointmentForm ? <button className="public-callback-trigger" type="button" onClick={() => { setStatusLink(''); setShowAppointmentForm(true) }}>Request an appointment</button> : <AppointmentRequestForm
              timezone={shopTimezone} name={appointmentName} setName={setAppointmentName} phone={appointmentPhone} setPhone={setAppointmentPhone}
              consent={appointmentConsent} setConsent={setAppointmentConsent} error={appointmentError} busy={appointmentBusy}
              onCancel={() => setShowAppointmentForm(false)} onSubmit={submitAppointment}>
              {appointmentAvailability ? <p>Service: {availabilityServiceName} · 30 minutes</p> : <label>Requested service<input maxLength={120} required value={appointmentService} onChange={(event) => setAppointmentService(event.target.value)} /></label>}
              <label>Preferred date<input type="date" required value={appointmentDate} onChange={(event) => { setAppointmentDate(event.target.value); setAppointmentSlot(''); setAppointmentTime('') }} /></label>
              {appointmentAvailability ? <label>Available time ({shopTimezone})<select required value={appointmentSlot} onChange={(event) => setAppointmentSlot(event.target.value)} disabled={!appointmentDate || slotsLoading}><option value="">{slotsLoading ? 'Loading times…' : availableSlots.length ? 'Choose a time' : 'No available times'}</option>{availableSlots.map((slot) => <option value={slot.slotStart} key={slot.slotStart}>{slot.time}</option>)}</select></label> : <label>Preferred time ({shopTimezone})<input type="time" required value={appointmentTime} onChange={(event) => setAppointmentTime(event.target.value)} /></label>}
            </AppointmentRequestForm>}
          </div>}
          <form className="public-chat-input" onSubmit={sendQuestion}>
            <input value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={500} placeholder="Ask a question…" aria-label="Ask a question" disabled={isLoading || isSending} />
            <button type="submit" disabled={!question.trim() || isLoading || isSending} aria-label="Send question">Send</button>
          </form>
        </>}
        <footer className="public-chat-footer">POWERED BY <strong>shopreply</strong></footer>
      </section>
    </main>
  )
}
