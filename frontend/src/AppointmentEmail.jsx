import { useState } from 'react'

export default function AppointmentEmail({ fragment }) {
  const [state, setState] = useState('ready')
  const match = /^([a-f0-9]{32})\.([a-f0-9]{24})\.([a-f0-9]{64})$/.exec(fragment)

  async function confirm() {
    const [, widget, id, token] = match
    setState('busy')
    try {
      const response = await fetch(`/api/public/widgets/${widget}/appointment-requests/${id}/verify-email`, {
        method: 'POST', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
      })
      setState(response.ok ? 'verified' : response.status === 404 ? 'invalid' : 'error')
    } catch { setState('error') }
  }

  return <main className="email-conversation">
    <h1>Confirm appointment emails</h1>
    {!match || state === 'invalid' ? <p role="alert">This link is invalid, expired or already used.</p>
      : state === 'verified' ? <p role="status">Email verified for this request. Use your status link to check the shop’s decision.</p>
      : <>
        <p>Confirm only if you requested an email about this appointment. This does not book a slot.</p>
        {state === 'error' && <p role="alert">Could not verify your email. Try again later.</p>}
        <button className="save-button" disabled={state === 'busy'} onClick={confirm}>Confirm email</button>
      </>}
  </main>
}
