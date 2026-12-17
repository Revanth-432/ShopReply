export default function AppointmentRequestForm({ children, emailOption, timezone, name, setName, phone, setPhone, consent, setConsent, busy, error, onCancel, onSubmit, submitLabel = 'Send request', lockFields = false }) {
  return (
    <form className="public-callback-form" onSubmit={onSubmit}>
      <strong>Request an appointment</strong><p className="widget-note">Shop timezone: {timezone}</p>
      {error && <p className="public-callback-error" role="alert">{error}</p>}
      {children}
      <label>Name<input autoComplete="name" maxLength={100} required value={name} onChange={(event) => setName(event.target.value)} disabled={lockFields && busy} /></label>
      <label>Phone number<input autoComplete="tel" type="tel" maxLength={30} required value={phone} onChange={(event) => setPhone(event.target.value)} disabled={lockFields && busy} /></label>
      <label className="public-callback-consent"><input type="checkbox" required checked={consent} onChange={(event) => setConsent(event.target.checked)} disabled={lockFields && busy} />I agree to share these details with this shop to request an appointment.</label>
      {emailOption && <>
        <label className="public-callback-consent"><input type="checkbox" checked={emailOption.enabled} disabled={busy} onChange={event => emailOption.set({ enabled: event.target.checked, address: '' })} />Email me the shop’s decision for this request only (optional).</label>
        {emailOption.enabled && <label>Email for appointment updates<input required type="email" autoComplete="email" maxLength={254} disabled={busy} value={emailOption.address} onChange={event => emailOption.set({ enabled: true, address: event.target.value })} />You’ll need to verify this address.</label>}
      </>}
      <div><button type="button" onClick={onCancel} disabled={busy}>Cancel</button><button type="submit" disabled={busy}>{busy ? 'Sending…' : submitLabel}</button></div>
    </form>
  )
}
