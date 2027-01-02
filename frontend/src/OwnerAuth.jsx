import { useEffect, useRef, useState } from 'react'
import { AuthExperience, AuthIcon } from './AuthExperience.jsx'
import { Drawer, ThemePicker } from './Interface.jsx'
import { ownerFetch } from './ownerFetch.js'
import './OwnerAuth.css'

async function authRequest(path, body, csrf) {
  const url = '/api/auth/' + path
  const submit = token => ownerFetch(url, {
    method:'POST', headers:{'Content-Type':'application/json','X-CSRF-Token':token}, body:JSON.stringify(body),
  })
  const fresh = async () => (await (await fetch('/api/auth/csrf')).json()).csrfToken
  let res = body ? await submit(csrf || await fresh()) : await ownerFetch(url)
  if (body && res.status === 403 && (await res.clone().json()).code === 'CSRF_INVALID') res = await submit(await fresh())
  const data = await res.json()
  if (!res.ok) throw Error(data.error || 'Please try again.')
  return data
}

function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(fn) {
    if (busy) return
    setBusy(true)
    setError('')
    try { await fn() }
    catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }
  return {busy, error, setError, run}
}

function Password({id='auth-password', label='Password', value, change, creating=false, strength=false}) {
  const [shown, show] = useState(false)
  const hint = value.length < 8 ? 'Use 8 to 128 characters.' :
    value.length < 12 ? 'Short. A longer passphrase is better.' :
    new Set(value).size < 7 ? 'Try more varied characters.' : 'Good length. Use a unique passphrase.'
  return <>
    <label htmlFor={id}>{label}</label>
    <div className="sr-field">
      <input id={id} required autoComplete={creating?'new-password':'current-password'} value={value}
        type={shown?'text':'password'} minLength={8} maxLength={128} placeholder={creating?'Enter a new password':'Enter your password'}
        onChange={e=>change(e.target.value)} aria-describedby={strength?id+'-hint':undefined}/>
      <button type="button" aria-label={(shown?'Hide ':'Show ')+label.toLowerCase()} aria-controls={id} onClick={()=>show(!shown)}>
        <AuthIcon name={shown?'hidden':'eye'} size={20}/>
      </button>
    </div>
    {strength && <small id={id+'-hint'} aria-live="polite">{hint}</small>}
  </>
}

function NewPassword({password, setPassword, confirmation, confirm, signup}) {
  return <>
    <Password value={password} change={setPassword} label={signup?'Password':'New password'} creating strength/>
    <Password id="confirm-password" value={confirmation} change={confirm} label="Confirm password" creating/>
  </>
}

function Code({code, change, until, resend, busy}) {
  const [now, tick] = useState(Date.now)
  const seconds = Math.max(0,Math.ceil((until-now)/1000))
  useEffect(()=>{
    if (seconds > 0) {
      const timer = setTimeout(()=>tick(Date.now()),1000)
      return ()=>clearTimeout(timer)
    }
  },[seconds, now])
  return <>
    <label htmlFor="auth-code">Six-digit code</label>
    <div className="sr-field">
      <input id="auth-code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" required
        placeholder="000000" value={code} onChange={e=>change(e.target.value.replace(/\D/g,'').slice(0,6))}/>
    </div>
    <div className="auth-row"><small>Valid for 5 minutes</small>
      <button type="button" className="auth-switch" disabled={busy || seconds>0} onClick={resend}>
        {seconds ? 'Resend in '+seconds+'s' : 'Resend code'}
      </button>
    </div>
  </>
}

// Isolate Google's per-page initialization from the rest of the SPA. Only an
// explicitly configured button loads GIS, never the recovery or widget pages.
function GoogleButton({csrf, busy, onCredential, children}) {
  const [options,setOptions] = useState(null)
  const [attempt,retry] = useState(0)
  const [state,status] = useState('loading')
  const frame = useRef(null)
  useEffect(()=>{
    let active = true
    async function start() {
      try {
        const {googleClientId} = await authRequest('options')
        if (!active) return
        if (!googleClientId) return status('off')
        const {nonce} = await authRequest('google/nonce',{},csrf)
        if (active) setOptions({clientId:googleClientId,nonce})
      } catch { if (active) status('failed') }
    }
    start()
    return ()=>{ active=false }
  },[csrf,attempt])
  useEffect(()=>{
    function receive(event) {
      if (!frame.current || event.source!==frame.current.contentWindow || event.origin!==location.origin) return
      const {type,credential} = event.data || {}
      if (type==='ready' || type==='waiting' || type==='failed') status(type)
      if (type==='credential' && typeof credential==='string' && !busy) {
        setOptions(null)
        status('loading')
        onCredential(credential).finally(()=>retry(n=>n+1))
      }
    }
    window.addEventListener('message',receive)
    return ()=>window.removeEventListener('message',receive)
  },[onCredential,busy])
  useEffect(()=>{
    if (!options) return
    const timer = setTimeout(()=>status('failed'), 295000)
    return ()=>clearTimeout(timer)
  },[options])
  if (state==='off') return <button type="button" className="google-off" disabled>Google sign-in unavailable</button>
  return <>{children}<div className="google-choice">
    {options && state!=='failed' && <iframe title="Continue with Google" ref={frame} src="/google-signin.html"
      onLoad={()=>frame.current.contentWindow.postMessage(options,location.origin)} />}
    {state==='loading' && <small role="status">Loading Google sign-in…</small>}
    {['waiting','failed'].includes(state) && <small role="status">{state==='waiting'?'Finish in the Google window or cancel here.':'Google sign-in is unavailable or expired.'}{' '}
      <button type="button" className="auth-switch" onClick={()=>{ setOptions(null);status('loading');retry(n=>n+1) }}>
        {state==='waiting'?'Cancel':'Try again'}
      </button></small>}
  </div></>
}

const headings = {
  login:'Welcome back.', register:'Create your account.', code:'Check your email.',
  forgot:'Forgot password?', sent:'Check your email.', reset:'Reset password.', done:'Password updated.',
}
const captions = {
  login:'Sign in to manage your shop and reply to customers.',
  register:'Bring your answers, enquiries and appointments together.',
  forgot:'Enter your verified owner email to request a reset link.',
  reset:'Choose a unique password for your account.',
  done:'Sign in with your new password. Previous sessions have ended. Returning to sign in shortly.',
}

export function SignIn({mode, csrf, initialError, onSignedIn, resetToken}) {
  const [step, move] = useState(mode)
  const [email,setEmail] = useState('')
  const [password,setPassword] = useState('')
  const [confirmation,confirm] = useState('')
  const [remember,rememberMe] = useState(false)
  const [terms,accept] = useState(false)
  const [challenge,start] = useState(null)
  const [code,change] = useState('')
  const [resetState,setReset] = useState('checking')
  const {busy,error,setError,run} = useAction()
  const signup = step==='register'
  const main = signup || step==='login'
  const [notice,show] = useState('')
  const title = useRef(null)
  useEffect(()=>{
    if (mode !== 'reset') return
    let active=true
    authRequest('reset/check',{token:resetToken},csrf).then(()=>{if(active)setReset('valid')})
      .catch(e=>{if(active){setReset('failed');setError(e.message)}})
    return ()=>{active=false}
  },[csrf,mode,resetToken,setError])
  useEffect(()=>{
    title.current?.focus({preventScroll:true})
    window.scrollTo(0,0)
  },[step])
  useEffect(()=>{
    if (step !== 'done') return
    const timer = setTimeout(()=>location.replace('/#login'), 10000)
    return ()=>clearTimeout(timer)
  },[step])
  function go(next) {
    move(next);setError('');show('');change('');start(null);confirm('');setPassword('');accept(false)
  }
  function begin(data,path) {
    start({path, id:data.challengeId, until:Date.now()+data.retryAfter*1000})
    show(data.message)
    change('')
    move('code')
  }
  async function send(path) {
    const data = await authRequest(path, path==='register'?{email,password,confirmation}:path==='login'?{email,password}:{email},csrf)
    if (path==='forgot') {show(data.message+' It expires in 15 minutes.');move('sent')}
    else begin(data,path)
  }
  function submit(event) {
    event.preventDefault()
    run(async()=>{
      if ((signup || step==='reset') && password!==confirmation) throw Error('Passwords do not match.')
      if (['register','forgot'].includes(step)) return send(step)
      if (step==='reset') {
        await authRequest('reset',{token:resetToken,password,confirmation},csrf)
        go('done')
        return
      }
      const data = step==='code' ? await authRequest((challenge.path==='login'?'login':'register')+'/verify',
        {challengeId:challenge.id, code, remember},csrf) : await authRequest('login',{email,password,remember},csrf)
      if (data.challengeId) return begin(data,'login')
      await onSignedIn(data)
    })
  }
  function google(credential) {
    return run(async()=>{
      if (signup && !terms) throw Error('Confirm the signup terms, then choose Google again.')
      const data=await authRequest('google',{credential,remember,acceptTerms:signup && terms},csrf)
      if (data.challengeId) {setEmail(data.email);begin(data,'google')}
      else await onSignedIn(data)
    })
  }
  const action = {login:'Sign in',register:'Create account',code:'Verify code',forgot:'Send reset link',reset:'Reset password'}[step]
  const link = (name,to) => <button type="button" className="auth-switch" disabled={busy} onClick={()=>go(to)}>{name}</button>
  return <AuthExperience registering={signup} themePicker={<ThemePicker/>}>
    <form className="sr-form owner-auth" key={step} onSubmit={submit} aria-busy={busy}>
      <h1 id="sr-auth-title" ref={title} tabIndex={-1}>{headings[step]}</h1>
      <p>{notice || captions[step]} {step==='code' && <strong>{email}</strong>}</p>
      {main && <>
        <GoogleButton csrf={csrf} busy={busy} onCredential={google}>
        {signup && <label className="auth-check"><input type="checkbox" checked={terms} onChange={e=>accept(e.target.checked)}/>
          For Google signup, I agree to create a ShopReply account and use it only for businesses I’m authorized to manage.</label>}
        </GoogleButton>
        <div className="auth-divider">or use email</div>
      </>}
      {(main || step==='forgot') && <>
        <label htmlFor="auth-email">Email</label>
        <div className="sr-field"><input id="auth-email" type="email" required autoComplete="email" maxLength={254}
          value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@example.com"/></div>
      </>}
      {step==='login' && <Password value={password} change={setPassword}/>}
      {(signup || (step==='reset' && resetState==='valid')) &&
        <NewPassword {...{password,setPassword,confirmation,confirm,signup}}/>}
      {step==='code' && <Code {...{code,change,busy}} until={challenge.until} resend={()=>challenge.path==='google'?go('register'):run(()=>send(challenge.path))}/>}
      {(main) && <div className="auth-row">
        <label className="auth-check"><input type="checkbox" checked={remember} onChange={e=>rememberMe(e.target.checked)}/>Remember me</label>
        {step==='login' && link('Forgot password?','forgot')}
      </div>}
      {step==='reset' && resetState==='checking' && <div role="status">Checking your link…</div>}
      {(error || initialError) && <div className="auth-error" role="alert">{error || initialError}</div>}
      {action && (step!=='reset'||resetState==='valid') && <button type="submit" className="auth-submit" disabled={busy}>{busy?'Please wait…':action}</button>}
      <div className="sr-switch-line">
        {step==='code' && link('Change email',challenge.path==='login'?'login':'register')}
        {step==='login' && <>Don’t have an account? <a href="#register">Create an account</a></>}
        {['forgot','register','sent','code'].includes(step) && (mode==='login'?link('Back to sign in','login'):<a href="#login">Back to sign in</a>)}
        {step==='sent' && link('Try another email','forgot')}
        {step==='reset' && <a href="/#forgot">Request another link</a>}
        {(step==='done'||step==='reset') && <a href="/#login">Back to sign in</a>}
      </div>
    </form>
  </AuthExperience>
}

export function AccountSecurity({name, csrf, onClose}) {
  const {busy, error, setError, run} = useAction()
  const [info,update] = useState(null)
  const [currentPassword,current] = useState('')
  const [password,setPassword] = useState('')
  const [confirmation,confirm] = useState('')
  const [challenge,start] = useState(null)
  const [code,change] = useState('')
  const [notice,show] = useState('')
  useEffect(()=>{
    let active=true
    authRequest('security').then(data=>{if(active)update(data)}).catch(e=>{if(active)setError(e.message)})
    return ()=>{active=false}
  },[setError])
  function action(path, message, extra={}) {
    return run(async()=>{
      show('')
      const result=await authRequest(path,{currentPassword,...extra},csrf)
      if (path==='logout-all') {
        history.replaceState(null, '', '/#login')
        location.reload()
        return
      }
      if (result.challengeId) {
        start({...result,until:Date.now()+result.retryAfter*1000})
        change('')
      } else {
        update(result)
        start(null)
        current('');setPassword('');confirm('')
      }
      show(message)
    })
  }
  const verifyEmail = ()=>action('email','Check your registered inbox for a code.')
  const connect = credential=>action('google/link','Google account connected.',{credential})
  return <Drawer title="Account & Security" onClose={onClose} busy={busy}>
    <div className="security-form sr-form">
      {info ? <>
        <section><h3>{name}</h3><p>{info.email}</p>
          <p>Email · {info.verified?'Verified':'Not verified'}<br/>Google · {info.google?'Connected':'Not connected'}</p>
        </section>
        {info.password ? <>
          <Password id="current-password" label="Current password" value={currentPassword} change={current}/>
          <small>Required before changing your account or signing out all devices.</small>
        </> : <>
          <p>Verify your connected Google account before setting a password or signing out everywhere.</p>
          <GoogleButton csrf={csrf} busy={busy} onCredential={credential=>action('google/reauth','Google verified for five minutes.',{credential})}/>
        </>}
        {!info.verified && <section>
          {challenge ? <>
            <Code {...{code,change,busy}} until={challenge.until} resend={verifyEmail}/>
            <button disabled={busy} onClick={()=>action('email/verify','Email verified. You can now link Google.',{challengeId:challenge.challengeId, code})}>Confirm email</button>
          </>:<button disabled={busy} onClick={verifyEmail}>Verify email</button>}
        </section>}
        <section><h3>Google account</h3>
          {info.google ? <>
            <button disabled={busy||!info.password||!info.verified} onClick={()=>action('google/unlink','Google account disconnected.')}>Unlink Google account</button>
            {!info.password && <small>Set a password before unlinking Google.</small>}
          </> : info.verified ? <>
            <p>Link Google account using the same verified address.</p>
            <GoogleButton csrf={csrf} busy={busy} onCredential={connect}/>
          </> : <p>Verify your email before linking Google.</p>}
        </section>
        <form onSubmit={e=>{ e.preventDefault(); action('password','Password updated. Other sessions have ended.',{password,confirmation}) }}>
          <NewPassword {...{password,setPassword,confirmation,confirm}}/>
          <button className="save-button" disabled={busy}>{info.password?'Change password':'Set password'}</button>
        </form>
        <section><button disabled={busy} onClick={()=>{
          if(window.confirm('Sign out of ShopReply on all devices, including this one?')) action('logout-all')
        }}>Sign out of all devices</button></section>
      </> : !error && <p>Checking security settings…</p>}
      <div className="auth-result">
        {error ? <p className="api-alert" role="alert">{error}</p> : <p role="status">{busy?'Please wait…':notice}</p>}
      </div>
    </div>
  </Drawer>
}

