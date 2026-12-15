export default function AppointmentRequestForm({ children, timezone, name, setName, phone, setPhone, consent, setConsent, busy, error, onCancel, onSubmit, submitLabel = 'Send request', lockFields = false }) {
  return (
    <form className="public-callback-form" onSubmit={onSubmit}>
      <strong>Request an appointment</strong><p className="widget-note">Shop timezone: {timezone}</p>
      {error && <p className="public-callback-error" role="alert">{error}</p>}
      {children}
      <label>Name<input autoComplete="name" maxLength={100} required value={name} onChange={(event) => setName(event.target.value)} disabled={lockFields && busy} /></label>
      <label>Phone number<input autoComplete="tel" type="tel" maxLength={30} required value={phone} onChange={(event) => setPhone(event.target.value)} disabled={lockFields && busy} /></label>
      <label className="public-callback-consent"><input type="checkbox" required checked={consent} onChange={(event) => setConsent(event.target.checked)} disabled={lockFields && busy} />I agree to share these details with this shop to request an appointment.</label>
      <div><button type="button" onClick={onCancel} disabled={busy}>Cancel</button><button type="submit" disabled={busy}>{busy ? 'Sending…' : submitLabel}</button></div>
    </form>
  )
}
