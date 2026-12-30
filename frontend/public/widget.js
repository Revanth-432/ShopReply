(() => {
  const script = document.currentScript
  const widgetId = script?.getAttribute('data-widget-id')?.trim() || ''
  if (!/^[a-f0-9]{32}$/i.test(widgetId)) {
    console.error('ShopReply: a valid public widget ID is required in data-widget-id.')
    return
  }
  if (document.querySelector(`[data-shopreply-widget="${widgetId}"]`)) return

  let scriptUrl
  try {
    scriptUrl = new URL(script.src, document.baseURI)
    if (!['http:', 'https:'].includes(scriptUrl.protocol)) return
  } catch {
    return
  }

  const widgetOrigin = scriptUrl.origin
  const frameUrl = new URL(`/embed/${encodeURIComponent(widgetId)}`, widgetOrigin)
  if (location.origin === 'http://127.0.0.1:4174' && location.pathname === '/install-test.html') {
    frameUrl.hash = 'install-test'
  }
  const host = document.createElement('div')
  host.setAttribute('data-shopreply-widget', widgetId)
  host.setAttribute('data-shopreply-origin', widgetOrigin)
  const shadow = host.attachShadow({ mode: 'open' })
  const style = document.createElement('style')
  style.textContent = `
    :host { all: initial; }
    .launcher { position: fixed; z-index: 2147483000; right: 20px; bottom: 20px; min-height: 48px; padding: 0 18px; border: 0; border-radius: 8px; background: #29211c; color: #fff; font: 600 15px/1.2 system-ui, sans-serif; box-shadow: 0 4px 16px #2d1e1226; display:flex; align-items:center; gap:12px; transition:transform .16s,background-color .16s; cursor: pointer; }
    .launcher::before { content:""; display:block; box-sizing:border-box; width:26px; height:21px; background:radial-gradient(circle at 29% 50%,#fff 1.6px,transparent 2px),radial-gradient(circle at 50% 50%,#fff 1.6px,transparent 2px),radial-gradient(circle at 71% 50%,#fff 1.6px,transparent 2px),linear-gradient(135deg,#efbd8e,#af6439); border-radius:52% 52% 52% 12%; transform:rotate(-12deg);box-shadow:1px 2px 0 #784224; }
    .launcher:hover { transform:translateY(-2px); background:#462d21; }
    .launcher:focus-visible { outline: 3px solid #d48750; outline-offset: 3px; }
    .frame { position: fixed; z-index: 2147482999; right: 20px; bottom: 80px; width: 360px; height: min(560px, calc(100vh - 112px)); max-width: calc(100vw - 40px); border: 1px solid #ded6ce; border-radius: 10px; background: #fff; box-shadow: 0 8px 30px #28191022; transform-origin:bottom right;transition:transform .22s ease,opacity .18s; }
    .frame[hidden] { display: none; }
    @supports (transition-behavior: allow-discrete) {
      .frame { transition:transform .22s ease,opacity .18s,display .22s allow-discrete; }
      .frame[hidden] { opacity:0;transform:translateY(9px) scale(.98);pointer-events:none; }
      @starting-style { .frame:not([hidden]) {opacity:0;transform:translateY(9px) scale(.98)} }
    }
    @media(prefers-reduced-motion:reduce){.frame,.launcher{transition:none}}

    @media (max-width: 480px) { .frame { right: 12px; bottom: 72px; width: calc(100vw - 24px); height: min(560px, calc(100vh - 92px)); max-width: none; } .launcher { right: 12px; bottom: 12px; } }
  `
  const launcher = document.createElement('button')
  launcher.className = 'launcher'
  launcher.type = 'button'
  launcher.textContent = 'Chat with us'
  launcher.setAttribute('aria-expanded', 'false')
  launcher.setAttribute('aria-label', 'Open ShopReply chat')
  const frame = document.createElement('iframe')
  frame.className = 'frame'
  frame.title = 'ShopReply customer chat'
  frame.src = frameUrl.href
  frame.loading = 'lazy'
  frame.referrerPolicy = 'no-referrer'
  frame.hidden = true
  const frameId = `shopreply-frame-${widgetId}`
  frame.id = frameId
  launcher.setAttribute('aria-controls', frameId)
  launcher.addEventListener('click', () => {
    const opening = frame.hidden
    frame.hidden = !opening
    launcher.setAttribute('aria-expanded', String(opening))
    launcher.setAttribute('aria-label', opening ? 'Close ShopReply chat' : 'Open ShopReply chat')
    launcher.textContent = opening ? 'Close chat' : 'Chat with us'
    if (opening) frame.focus()
  })
  shadow.append(style, frame, launcher)
  document.body.append(host)
})()
