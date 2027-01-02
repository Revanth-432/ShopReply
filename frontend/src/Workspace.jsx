import { AccountSecurity } from './OwnerAuth.jsx'
import { useLayoutEffect, useRef, useState } from 'react'
import { Icon, Menu, ThemePicker } from './Interface.jsx'
import OwnerNotifications from './OwnerNotifications.jsx'
import { Wordmark, Sculpture } from './Brand.jsx'
import { Plans } from './Plans.jsx'

import { routes } from './workspaceData.js'

export function OwnerNavbar({ name, email, csrfToken, activePage, signOut, onOpen, onActivity, go }) {
  const [security, showSecurity] = useState(false)
  function link(page,label) {
    return <a aria-label={page==='preview'?'Chat Preview':undefined} title={page==='preview'?'Chat Preview':undefined} href={'#'+routes[page]} onClick={e => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      e.preventDefault()
      go(page)
    }} aria-current={page === activePage ? 'page' : undefined}>{label}</a>
  }
  const pages = <>{link('knowledge','Knowledge Base')}{link('catalogue','Catalogue')}{link('widget','Embed Widget')}</>
  const customers = <>{link('leads','Leads')}{link('appointments','Appointment Requests')}</>
  return <><header className="owner-header"><div>
    <Menu className="compact" label="Open navigation" button={<Icon name="menu"/>}>
      {link('insights','Dashboard')}{pages}<small>Customers</small>{customers}
    </Menu>
    <div className="shop-link">{link('insights',<><span className="monogram">{name?.[0]?.toUpperCase() || <Icon name="shop"/>}</span><strong>{name || 'ShopReply'}</strong></>)}</div>
    <nav aria-label="Main navigation">
      {pages}
      <Menu label="Customers" className={['leads','appointments','conversation'].includes(activePage) ? 'selected' : ''}
        button={<>Customers <Icon name="chevron" size={14}/></>}>{customers}</Menu>
    </nav>
    <div className="owner-actions">
      {link('preview',<><Icon name="chat"/><span>Chat Preview</span></>)}
      <OwnerNotifications csrfToken={csrfToken} email={email} onOpen={onOpen} onActivity={onActivity}/>
      <Menu label="Profile" className="profile" button={email[0].toUpperCase()}>
        <strong>{name}</strong><small>{email}</small>
        {link('dashboard',<><Icon name="shop"/>Business settings</>)}
        <button type="button" data-dismiss onClick={()=>showSecurity(true)}>Account &amp; Security</button>
        <span>Appearance</span><ThemePicker/>
        <button className="exit" type="button" onClick={signOut}><Icon name="logout"/>Sign out</button>
      </Menu>
    </div>
  </div></header>
  {security && <AccountSecurity name={name} csrf={csrfToken} onClose={()=>showSecurity(false)}/>}
  </>
}

const fields = ['Business category', 'Short description', 'Location', 'Website URL', 'Opening hours', 'Products or services', 'Preferred language', 'Support information']
const domains = ['Retail','Fashion and textiles','Restaurant','Beauty and salon','Healthcare','Education','Electronics','Professional services','E-commerce','Other']

export function Onboarding({ shop, onSave, onAdd, onDone, busy, error, signOut }) {
  const [step, next] = useState(1)
  const setup = useRef(null)
  useLayoutEffect(() => {
    const heading = setup.current.querySelector('h1')
    heading.tabIndex = -1
    heading.focus({ preventScroll:true })
    window.scrollTo(0, 0)
  }, [step])
  const [details, setDetails] = useState({})
  const [saving, setSaving] = useState(false)
  const [issue, setIssue] = useState('')
  const content = Object.entries(details).filter(([,v]) => v.trim()).map(([k,v]) => k+' — '+v.trim()).join('\n')
  function change(field,value) { setDetails({ ...details, [field]: value }) }
  function skip() {
    if (!content || window.confirm('Skip without saving the optional details?')) next(5)
  }
  async function save(event) {
    event.preventDefault()
    setSaving(true)
    try {
      await onAdd('Business information', content)
      next(5)
    } catch (e) { setIssue(e.message) }
    finally { setSaving(false) }
  }
  return <main ref={setup} className="intro onboard">
    <header className="row"><Wordmark staticMark/><ThemePicker/><button disabled={busy || saving} onClick={signOut}>Sign out</button></header>
    <ol>{['Plan','Domain','Shop','Details','Welcome'].map((name,i) => <li key={name} aria-current={step === i+1 ? 'step' : undefined} className={i<step ? 'reached':''}>{name}</li>)}</ol>
    {(issue || error) && <p role="alert" className="api-alert">{issue || error}</p>}
    {step === 1 && <><h1>Choose your plan</h1><Plans choose={() => next(2)}/>
      <button className="auth-switch" onClick={onDone}>Skip for now</button></>}
    <div className="setup-step" key={step}>
    {step > 1 && <Sculpture className="step-art" finish={step===2?'ivory':step===3?'espresso':'copper'}/>}
    {step === 2 && <section className="panel">
      <h1>What do you do?</h1>
      <p>Choose your business domain. It stays private and is only saved if you save your business information.</p>
      <div className="domain" role="group" aria-label="Business domain">{domains.map(name => <button type="button" key={name} disabled={saving} aria-pressed={details.Domain === name} onClick={() => change('Domain', details.Domain === name ? '' : name)}><Icon name="shop" size={15}/>{name}</button>)}</div>
      <div className="row"><button onClick={()=>next(1)}>Back</button><button className="save-button" onClick={()=>next(3)}>{details.Domain?'Continue':'Skip domain'}</button></div>
    </section>}
    {step === 3 && <form className="panel" onSubmit={async event => {
      if (await onSave(event,'name')) next(4)
    }}>
      <h1>Name your shop.</h1>
      {shop}
      <button type="button" disabled={busy} onClick={()=>next(2)}>Change domain</button>
      <p>We’ll use the first letter as your shop icon. You can add a private description and business details next.</p>
      <div className="row"><button type="button" disabled={busy} onClick={onDone}>Skip for now</button><button className="save-button" disabled={busy}>{busy ? 'Please wait…' : 'Save and continue'}</button></div>
    </form>}
    {step === 4 && <form className="panel" onSubmit={save}>
      <h1>Additional details</h1>
      <p>Optional. Save these as a private text source for the assistant in your Knowledge Base. This won’t change your profile, language settings or appointment schedule.</p>

      {details.Domain && <p>Domain · {details.Domain}</p>}
      <div className="optional">{fields.map(name => <label key={name}>{name}<input maxLength={500} value={details[name] || ''} disabled={saving} onChange={e => change(name,e.target.value)} /></label>)}</div>
      <div className="row"><button type="button" disabled={saving} onClick={skip}>Skip for now</button><button className="save-button" disabled={!content || saving}>{saving ? 'Saving…' : 'Save private source'}</button></div>
    </form>}
    {step === 5 && <div className="panel"><span className="tile-icon"><Icon name="check"/></span><h1>Your workspace is ready.</h1><p>Start adding your business information and configure your AI assistant.</p><button className="save-button" onClick={onDone}>Go to dashboard</button></div>}
    </div>
  </main>
}
