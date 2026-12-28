export default function ContactRequestForm({ emailOption, handoff, fields, busy, error, onCancel, onSubmit, submitLabel = 'Send request', lockFields = false }) {
  const { name, phone, question, message, consent } = fields
  const disabled = lockFields && busy
  return (
    <form className="public-callback-form" onSubmit={onSubmit}>
      <strong>{handoff ? 'Ask a person' : 'Request a callback'}</strong>
      {error && <p className="public-callback-error" role="alert">{error}</p>}
      <label>Name<input autoComplete="name" maxLength={100} required value={name.value} onChange={(event) => name.set(event.target.value)} disabled={disabled} /></label>
      <label>Phone number<input autoComplete="tel" type="tel" maxLength={30} required value={phone.value} onChange={(event) => phone.set(event.target.value)} disabled={disabled} /></label>
      {handoff && <label>Your question<textarea maxLength={500} rows={2} required value={question.value} onChange={(event) => question.set(event.target.value)} disabled={disabled} /></label>}
      {message && <label>Message (optional)<textarea maxLength={500} rows={2} value={message.value} onChange={(event) => message.set(event.target.value)} /></label>}
      <label className="public-callback-consent"><input type="checkbox" required checked={consent.value} onChange={(event) => consent.set(event.target.checked)} disabled={disabled} />{handoff ? 'I agree to share this question and my contact details with this shop so they can contact me about this request.' : 'I agree to share these details with this shop so they can contact me about this request.'}</label>
      {emailOption && !emailOption.enabled && <small>Email replies are unavailable. You can still chat here.</small>}
      {emailOption?.enabled && <>
        <label className="public-callback-consent"><input type="checkbox" checked={emailOption.emailConsent} disabled={busy} onChange={event => emailOption.setEmailConsent(event.target.checked)} />Email me replies for this conversation only (optional).</label>
        {emailOption.emailConsent && <label>Email for replies<input type="email" autoComplete="email" required maxLength={254} disabled={busy} value={emailOption.email} onChange={event => emailOption.setEmail(event.target.value)} />Confirm your address by email first. Continue the conversation on ShopReply.</label>}
      </>}
      <div><button type="button" onClick={onCancel} disabled={busy}>Cancel</button><button type="submit" disabled={busy}>{busy ? 'Sending…' : submitLabel}</button></div>
    </form>
  )
}
