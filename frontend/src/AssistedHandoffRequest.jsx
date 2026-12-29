import { ownerFetch as fetch } from './ownerFetch.js'
import { useRef, useState } from 'react'
import ContactRequestForm from './ContactRequestForm.jsx'

export default function AssistedHandoffRequest({ offer, csrfToken, onCancel, onSent }) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [question, setQuestion] = useState(offer.question)
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)

  async function submit(event) {
    event.preventDefault()
    if (!consent || pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/chat/preview/handoff-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken, 'Idempotency-Key': offer.idempotencyKey },
        body: JSON.stringify({ name, phone, question, consent }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok || payload.success !== true || !payload.conversationId) throw new Error(payload.error || 'Could not send your request.')
      onSent(payload.conversationId)
    } catch (submitError) {
      setError(submitError.message)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return (
    <div className="assisted-handoff">
      <ContactRequestForm handoff fields={{
        name: { value: name, set: setName }, phone: { value: phone, set: setPhone },
        question: { value: question, set: setQuestion }, consent: { value: consent, set: setConsent },
      }} busy={busy} error={error} onCancel={onCancel} onSubmit={submit} submitLabel="Submit" lockFields />
    </div>
  )
}
