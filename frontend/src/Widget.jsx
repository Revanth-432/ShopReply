import { useChatMemory } from './useChatMemory.js'
import { CatalogueResults, ChatMessages } from './ChatMessages.jsx'
import { VisitorConversation } from './VisitorConversation.jsx'
import { useEffect, useRef, useState } from 'react'
import AppointmentRequestForm from './AppointmentRequestForm.jsx'
import { AppointmentReceipt } from './AppointmentStatus.jsx'
import ContactRequestForm from './ContactRequestForm.jsx'
import './widget.css'

export default function Widget({ widgetId }) {
  const [shopName, setShopName] = useState('')
  const [question, setQuestion] = useState('')
  const [messages, setMessages] = useState([])
  const { chatId, resetChat } = useChatMemory()
  const [isLoading, setIsLoading] = useState(true)
  const [isSending, setIsSending] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const [error, setError] = useState('')
  const [callbackEnabled, setCallbackEnabled] = useState(false)
  const [intelligentChat, setIntelligentChat] = useState(false)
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
  const [conversation, setConversation] = useState(null)
  const [replyEmailEnabled, setReplyEmailEnabled] = useState(false)
  const [email, setEmail] = useState('')
  const [emailConsent, setEmailConsent] = useState(false)
  const appointmentAttempt = useRef(null)
  const [showAppointmentForm, setShowAppointmentForm] = useState(false)
  const [appointmentService, setAppointmentService] = useState('')
  const [appointmentDate, setAppointmentDate] = useState('')
  const [appointmentTime, setAppointmentTime] = useState('')
  const [appointmentSlot, setAppointmentSlot] = useState('')
  const suggestedSlot = useRef('')
  const [availableSlots, setAvailableSlots] = useState([])
  const [slotsLoading, setSlotsLoading] = useState(false)
  const [appointmentName, setAppointmentName] = useState('')
  const [appointmentPhone, setAppointmentPhone] = useState('')
  const [appointmentConsent, setAppointmentConsent] = useState(false)
  const [appointmentError, setAppointmentError] = useState('')
  const [statusLink, setStatusLink] = useState('')
  const [appointmentEmail, setAppointmentEmail] = useState({ enabled: false, address: '' })
  const [verificationNote, setVerificationNote] = useState('')
  const [appointmentBusy, setAppointmentBusy] = useState(false)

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
        setIntelligentChat(Boolean(payload.intelligentChat))
        setReplyEmailEnabled(Boolean(payload.replyEmailEnabled))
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
        const slots = payload.slots || []
        setAvailableSlots(slots)
        if (suggestedSlot.current) {
          const match = slots.find(slot => slot.slotStart === suggestedSlot.current)
          suggestedSlot.current = ''
          setAppointmentSlot(match?.slotStart || '')
          if (!match) setAppointmentError('That time is no longer available. Pick another time.')
        }
      } catch (slotError) {
        if (slotError.name !== 'AbortError') setAppointmentError(slotError.message)
      } finally {
        if (!controller.signal.aborted) setSlotsLoading(false)
      }
    }
    loadSlots()
    return () => controller.abort()
  }, [appointmentDate, appointmentAvailability, showAppointmentForm, widgetId])

  function startBotChat() {
    resetChat()
    setMessages(current => current.slice(0, 1))
    setQuestion('')
    setError('')
  }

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
        body: JSON.stringify({ question: submitted, chatId: chatId(), ...(window.location.hash === '#install-test' ? { installTest: true } : {}) }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || 'This chat is unavailable right now.')
      setShopName(payload.shopName)
      const missing = payload.unanswered || payload.answer === 'I don’t have that information yet.'
      const canAsk = callbackEnabled && !conversation
      const fallback = canAsk
        ? `I couldn’t confirm that. Would you like to ask the team at ${payload.shopName}?`
        : `I couldn’t confirm that from ${payload.shopName}’s information. Try asking about a specific service or policy.`
      setMessages((current) => [...current, {
        role: 'assistant', requestedService: payload.requestedService, catalogue: payload.catalogue, citations: payload.citations, text: missing && !payload.unanswered ? fallback : payload.answer,
        ...((missing || payload.handoffOffered) && canAsk ? { handoffQuestion: payload.handoffQuestion || submitted } : {}),
      }])
      const offer = payload.appointmentOffer
      if (offer && appointmentEnabled && appointmentAvailability && !showAppointmentForm &&
          offer.service === availabilityServiceName && offer.timezone === shopTimezone) {
        setAppointmentDate(offer.date)
        suggestedSlot.current = offer.slotStart
        setAppointmentSlot('')
        setAppointmentConsent(false)
        setStatusLink('')
        setShowAppointmentForm(true)
      }
    } catch (sendError) {
      if (sendError.message.includes('unavailable')) setUnavailable(true)
      setError(sendError.message)
      setMessages((current) => [...current, { role: 'assistant', text: sendError.message }])
    } finally {
      setIsSending(false)
    }
  }

  function dismissContact() {
    setCallbackConsent(false)
    setEmail('')
    setEmailConsent(false)
    setCallbackName('')
    setCallbackPhone('')
    setCallbackMessage('')
    setHandoffQuestion('')
    setShowCallbackForm(false)
    setHandoffMode(false)
    setCallbackError('')
    idempotencyKey.current = ''
    handoffToken.current = ''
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
        body: JSON.stringify({ name: callbackName, phone: callbackPhone, message: callbackMessage, consent: callbackConsent, ...(handoffMode ? { type: 'human_handoff', question: handoffQuestion, conversationToken: handoffToken.current, ...(emailConsent ? { email, emailConsent } : {}) } : {}) }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || 'Could not submit your request.')
      setCallbackState(handoffMode ? 'Your request was sent to the shop.' : 'Your callback request was sent to the shop.')
      if (handoffMode && payload.conversationId) {
        const acceptedConversation = { id: payload.conversationId, token: handoffToken.current, verification: payload.emailVerification }
        setConversation(acceptedConversation)
        setEmail('')
        setEmailConsent(false)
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
        body: JSON.stringify({ service: appointmentAvailability ? availabilityServiceName : appointmentService, date: appointmentDate, time: appointmentTime, ...(appointmentAvailability ? { slotStart: appointmentSlot } : {}), name: appointmentName, phone: appointmentPhone, consent: appointmentConsent, statusToken,
          ...(appointmentEmail.enabled && { email: appointmentEmail.address, emailConsent: true }),
        }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok || payload.success !== true) throw new Error(payload.error || 'Could not send your appointment request.')
      setStatusLink(`${window.location.origin}/appointment-status#${widgetId}.${payload.statusToken || statusToken}`)
      setVerificationNote({
        pending: 'Check your email and confirm within 15 minutes to receive the decision.',
        existing: 'Use the original verification email if you received one. Keep the status link.',
        failed: 'Could not send verification. Keep the status link to check the decision.',
      }[payload.emailVerification] || '')
      setAppointmentEmail({ enabled: false, address: '' })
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
          {!unavailable && messages.length > 1 && <button className="new-chat" type="button"
            title="Start a new bot chat. Your requests and conversation with the shop stay open."
            disabled={isSending || showCallbackForm || showAppointmentForm} onClick={startBotChat}>New chat</button>}
        </header>
        {unavailable ? <div className="public-chat-state" role="status">{error || 'This chat is unavailable right now.'}</div> : <>
          <ChatMessages className="public-chat-messages" messages={messages} pending={isSending}>
            {isLoading && <p className="public-chat-state">Loading chat…</p>}
            {intelligentChat && <small>Gemini may process your questions. Keep personal details out of chat.</small>}
            {messages.map((message, index) => <div className={`public-message ${message.role}`} key={`${index}-${message.role}`}>{message.catalogue ? <CatalogueResults catalogue={message.catalogue} /> : <p>{message.text}</p>}{message.citations?.length > 0 && <small className="chat-source">Source · {message.citations.join(' / ')}</small>}{callbackEnabled && message.handoffQuestion && !conversation && !showCallbackForm && <button className="public-callback-trigger" type="button" onClick={() => { setCallbackState(''); setCallbackError(''); idempotencyKey.current = ''; handoffToken.current = ''; setHandoffMode(true); setHandoffQuestion(message.handoffQuestion); setShowCallbackForm(true) }}>Ask a person</button>}</div>)}
            {isSending && <div className="public-message assistant"><p className="reply-wait" role="status"><span className="visually-hidden">Thinking…</span><i/><i/><i/></p></div>}
          </ChatMessages>
          {callbackEnabled && <div className="public-callback-area">
            {callbackState && <p className="public-callback-success" role="status">{callbackState}</p>}
            {conversation && <VisitorConversation widgetId={widgetId} conversation={conversation} />}
            {!showCallbackForm ? <button className="public-callback-trigger" type="button" onClick={() => { setCallbackState(''); setCallbackError(''); idempotencyKey.current = ''; handoffToken.current = ''; setHandoffMode(false); setShowCallbackForm(true) }}>Request a callback</button> : <ContactRequestForm
              emailOption={handoffMode && { enabled: replyEmailEnabled, email, setEmail, emailConsent, setEmailConsent }}
              handoff={handoffMode} busy={callbackBusy} error={callbackError} onSubmit={submitCallback}
              fields={{
                name: { value: callbackName, set: setCallbackName }, phone: { value: callbackPhone, set: setCallbackPhone },
                question: { value: handoffQuestion, set: setHandoffQuestion }, message: { value: callbackMessage, set: setCallbackMessage },
                consent: { value: callbackConsent, set: setCallbackConsent },
              }}
              onCancel={dismissContact} />}
          </div>}
          {appointmentEnabled && <div className="public-callback-area">
            {statusLink && <AppointmentReceipt link={statusLink} />}
            {statusLink && verificationNote && <p role="status">{verificationNote}</p>}
            {!showAppointmentForm ? <button className="public-callback-trigger" type="button" onClick={() => {
              const service = messages.at(-1)?.requestedService
              if (service && !appointmentAvailability && !appointmentService) setAppointmentService(service)
              setStatusLink('')
              setShowAppointmentForm(true)
            }}>Request an appointment</button> : <AppointmentRequestForm
              timezone={shopTimezone} name={appointmentName} setName={setAppointmentName} phone={appointmentPhone} setPhone={setAppointmentPhone}
              consent={appointmentConsent} setConsent={setAppointmentConsent} error={appointmentError} busy={appointmentBusy}
              emailOption={{ ...appointmentEmail, set: setAppointmentEmail }}
              onCancel={() => { setAppointmentConsent(false); setAppointmentName(''); setAppointmentPhone(''); setAppointmentEmail({ enabled: false, address: '' }); setShowAppointmentForm(false) }} onSubmit={submitAppointment}>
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
        <footer className="public-chat-footer">Powered by <strong>ShopReply</strong></footer>
      </section>
    </main>
  )
}
