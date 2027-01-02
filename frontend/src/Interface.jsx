import { useEffect, useLayoutEffect, useRef, useState } from 'react'

export function Icon({ name, size = 18 }) {
  const paths = {
    insights: <path d="M3 3v18h18M8 16v-5m5 5V5m5 11V8" />,
    menu: <path d="M3 6h18M3 12h18M3 18h18" />,
    close: <path d="m6 6 12 12M6 18 18 6" />,
    system: <><rect x="2" y="3" width="20" height="14" rx="2" /><path d="M12 17v4M8 21h8" /></>,
    light: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5" /></>,
    dark: <path d="M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z" />,
    leads: <><circle cx="9" cy="8" r="4" /><path d="M2 20v-1a6 5 0 0 1 6-5h2a6 5 0 0 1 6 5v1m0-16a4 4 0 0 1 0 8m2 2a6 5 0 0 1 4 5v1" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4m10-4v4M3 10h18M7 14h2m4 0h2m-8 3h2" /></>,
    catalogue: <><path d="M3 3h9l9 9-9 9-9-9Z" /><circle cx="8" cy="8" r="1.5" /></>,
    gaps: <><circle cx="12" cy="12" r="9" /><path d="M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1-1.5 2.4m0 3h.01" /></>,
    logout: <path d="M10 4H4v16h6m5-13 5 5-5 5m5-5H9" />,
    shop: <><path d="M3 10v10h18V10" /><path d="m3 10 2-6h14l2 6" /><path d="M3 10a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0" /><path d="M9 20v-6h6v6" /></>,
    chat: <><path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z" /></>,
    send: <><path d="m22 2-7 20-4-9-9-4Z" /><path d="M22 2 11 13" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    chevron: <path d="m9 18 6-6-6-6" />,
    plus: <><path d="M12 5v14" /><path d="M5 12h14" /></>,
    knowledge: <><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 0 4 22z" /><path d="M4 5.5v16" /><path d="M8 7h8M8 11h8" /></>,
    embed: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="m8 10-2 2 2 2M16 10l2 2-2 2M14 9l-2 6" /></>,
  }

  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>
}


const themeOptions = ['system', 'light', 'dark']

// Only the owner's app reads a saved appearance. Embeds follow the visitor's system.
if (!window.location.pathname.startsWith('/embed/')) {
  try {
    const saved = localStorage.getItem('shopreply.theme')
    if (themeOptions.includes(saved)) document.documentElement.dataset.theme = saved
  } catch {
    // Use system colours when storage is unavailable.
  }
}

export function ThemePicker() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || 'system')

  function selectTheme(value) {
    setTheme(value)
    document.documentElement.dataset.theme = value
    try {
      localStorage.setItem('shopreply.theme', value)
    } catch {
      // The selection still applies in tabs where storage is blocked.
    }
  }

  return (
    <div className="theme-picker" role="group" aria-label="Appearance">
      {themeOptions.map((option) => (
        <button key={option} type="button" aria-label={`Use ${option} theme`} title={`Use ${option} theme`}
          aria-pressed={theme === option} onClick={() => selectTheme(option)}>
          <Icon name={option} size={17} />
        </button>
      ))}
    </div>
  )
}


export function Drawer({ title, onClose, busy, children }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog className="sheet" ref={ref} aria-label={title}
    onCancel={e => { e.preventDefault(); if (!busy) onClose() }}
    onClick={e => { if (e.target === ref.current && !busy) onClose() }}>
    <div>
      <header className="row"><h2>{title}</h2><button className="icon-button" type="button" aria-label="Close panel" disabled={busy} onClick={onClose}><Icon name="close" /></button></header>
      {children}
    </div>
  </dialog>
}

export function Menu({ label, button, className='', children }) {
  const root = useRef(null)
  const trigger = useRef(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    function dismiss(event) {
      if (event.key === 'Escape') {
        setOpen(false)
        trigger.current.focus()
      } else if (!root.current.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    document.addEventListener('keydown', dismiss)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
      document.removeEventListener('keydown', dismiss)
    }
  }, [open])
  return <div className={'menu '+className} ref={root}>
    <button type="button" ref={trigger} title={label} aria-label={label} aria-expanded={open}
      onClick={() => setOpen(!open)} onKeyDown={e => {
        if (e.key === 'ArrowDown') {
          e.preventDefault()
          setOpen(true)
          requestAnimationFrame(() => root.current?.querySelector('.popover :is(a,button)')?.focus())
        }
      }}>{button}</button>
    {open && <div className="popover" onClick={e => { if (e.target.closest('a, .exit, [data-dismiss]')) setOpen(false) }}
      onKeyDown={e => {
        if (!['ArrowDown','ArrowUp'].includes(e.key)) return
        const list = [...e.currentTarget.querySelectorAll('a,button')]
        const index = list.indexOf(e.target)
        e.preventDefault()
        list[(index + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus()
      }}>{children}</div>}
  </div>
}

export function Tile({ icon, title, children, action, ...props }) {
  return <button className="tile" data-icon={icon} type="button" {...props}>
    <span className="tile-icon"><Icon name={icon} size={21}/></span>
    <strong>{title}</strong><span>{children}</span><b>{action}<Icon name="chevron" size={15}/></b>
  </button>
}

export function Loading({ label }) {
  return <div className="skeleton" role="status">{label}…</div>
}
