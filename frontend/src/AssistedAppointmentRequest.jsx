import { ownerFetch as fetch } from './ownerFetch.js'
import { useRef, useState } from 'react'
import AppointmentRequestForm from './AppointmentRequestForm.jsx'

export default function AssistedAppointmentRequest({ offer, csrfToken, onCancel, onSent }) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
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
      const response = await fetch('/api/appointment-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken, 'Idempotency-Key': offer.idempotencyKey },
        body: JSON.stringify({ service: offer.service, slotStart: offer.slotStart, timezone: offer.timezone, name, phone, consent }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok || payload.success !== true) throw new Error(payload.error || 'Could not send your appointment request.')
      onSent()
    } catch (submitError) {
      setError(submitError.message)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return (
    <div className="assisted-appointment">
      <AppointmentRequestForm timezone={offer.timezone} name={name} setName={setName} phone={phone} setPhone={setPhone}
        consent={consent} setConsent={setConsent} error={error} busy={busy} onCancel={onCancel} onSubmit={submit}
        submitLabel="Submit request" lockFields>
        <p>{offer.service} · 30 minutes</p>
        <p>{new Intl.DateTimeFormat('en', { timeZone: offer.timezone, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(offer.slotStart))}</p>
      </AppointmentRequestForm>
    </div>
  )
}
