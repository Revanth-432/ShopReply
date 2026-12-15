import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import Widget from './Widget.jsx'
import AppointmentStatus from './AppointmentStatus.jsx'

const embedMatch = window.location.pathname.match(/^\/embed\/([a-f0-9]{32})\/?$/i)
const isEmbedPath = window.location.pathname.startsWith('/embed/')
const isStatusPage = /^\/appointment-status\/?$/.test(window.location.pathname)

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {isStatusPage ? <AppointmentStatus /> : isEmbedPath ? <Widget widgetId={embedMatch?.[1] || ''} /> : <App />}
  </StrictMode>,
)
