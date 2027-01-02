import { EmailPage } from './VisitorConversation.jsx'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './App.css'
import OwnerApp from './OwnerApp.jsx'

import Widget from './Widget.jsx'
import AppointmentStatus from './AppointmentStatus.jsx'
import AppointmentEmail from './AppointmentEmail.jsx'

const embedMatch = window.location.pathname.match(/^\/embed\/([a-f0-9]{32})\/?$/i)
const isEmbedPath = window.location.pathname.startsWith('/embed/')
const isStatusPage = /^\/appointment-status\/?$/.test(window.location.pathname)

const resetToken = location.pathname === '/reset-password' ? location.hash.slice(1) : undefined
if (resetToken !== undefined) history.replaceState(null, '', location.pathname)

const emailPath = /^\/(conversation|verify-email|verify-appointment-email)\/?$/.exec(location.pathname)
const fragment = emailPath && location.hash.slice(1)
if (emailPath) history.replaceState(null, '', location.pathname)

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {emailPath?.[1] === 'verify-appointment-email' ? <AppointmentEmail fragment={fragment} />
      : emailPath ? <EmailPage verify={emailPath[1] === 'verify-email'} fragment={fragment} /> : isStatusPage ? <AppointmentStatus /> : isEmbedPath ? <Widget widgetId={embedMatch?.[1] || ''} /> : <OwnerApp resetToken={resetToken}/>}
  </StrictMode>,
)
