import { ownerFetch as fetch, setOwnerEmail } from './ownerFetch.js'
import { useChatMemory } from './useChatMemory.js'
import { CatalogueResults, ChatMessages } from './ChatMessages.jsx'
import { useEffect, useRef, useState } from 'react'
import AssistedAppointmentRequest from './AssistedAppointmentRequest.jsx'
import AssistedHandoffRequest from './AssistedHandoffRequest.jsx'
import CataloguePage from './CataloguePage.jsx'
import ConversationSummary from './ConversationSummary.jsx'
import InsightsPage from './InsightsPage.jsx'
import OwnerNotifications from './OwnerNotifications.jsx'
import LeadReview from './LeadReview.jsx'
import KnowledgeGapsPage, { KnowledgeGapReview } from './KnowledgeGapsPage.jsx'
import './App.css'

const emptyFaqs = () => Array.from({ length: 3 }, () => ({ question: '', answer: '' }))
const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const defaultWeeklyHours = (saved = []) => Array.from({ length: 7 }, (_, dayOfWeek) => {
  const row = saved.find((item) => item.dayOfWeek === dayOfWeek)
  return { dayOfWeek, enabled: Boolean(row?.enabled), startTime: row?.startTime || '09:00', endTime: row?.endTime || '17:00' }
})
const halfHourTimes = Array.from({ length: 48 }, (_, index) => `${String(Math.floor(index / 2)).padStart(2, '0')}:${index % 2 ? '30' : '00'}`)
const privatePreviewReceipts = {
  hi: { appointment: 'अनुरोध भेज दिया गया है। अपॉइंटमेंट की पुष्टि अभी बाकी है।', handoff: 'आपका अनुरोध दुकान को भेज दिया गया है।' },
  'hi-Latn': { appointment: 'Request bhej di hai. Appointment abhi confirm nahi hui hai.', handoff: 'Aapki request dukaan ko bhej di hai.' },
  en: { appointment: 'Request sent. Your appointment isn’t confirmed yet.', handoff: 'Your request was sent to the shop.' },
  te: { appointment: 'అభ్యర్థన పంపాం. మీ అపాయింట్‌మెంట్ ఇంకా నిర్ధారణ కాలేదు.', handoff: 'మీ అభ్యర్థనను దుకాణానికి పంపాం.' },
  'te-Latn': { appointment: 'Request pampinchamu. Mee appointment inka confirm kaaledu.', handoff: 'Mee request ni shop ki pampinchamu.' },
}

function normalizeFaqs(faqs = []) {
  return faqs
    .map((faq) => ({ question: faq.question.trim(), answer: faq.answer.trim() }))
    .filter((faq) => faq.question || faq.answer)
}

function fitFaqSlots(faqs = []) {
  return Array.from({ length: 3 }, (_, index) => ({
    question: faqs[index]?.question ?? '',
    answer: faqs[index]?.answer ?? '',
  }))
}

function SignIn({ busy, error, onSubmit }) {
  const [mode, setMode] = useState('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const registering = mode === 'register'
  return (
    <main className="auth-screen">
      <ThemePicker />
      <form className="auth-card" onSubmit={(event) => onSubmit(event, mode, email, password)}>
        <a className="brand auth-brand" href="#top" aria-label="ShopReply home"><span className="brand-mark"><Icon name="shop" size={19} /></span><span>ShopReply</span></a>
        <h1>{registering ? 'Create your owner account' : 'Sign in to ShopReply'}</h1>
        <p>{registering ? 'Create an account to set up your shop.' : 'Sign in to manage your shop and preview.'}</p>
        {error && <div className="auth-error" role="alert">{error}</div>}
        <label htmlFor="auth-email">Email</label>
        <input id="auth-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
        <label htmlFor="auth-password">Password</label>
        <input id="auth-password" type="password" autoComplete={registering ? 'new-password' : 'current-password'} minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} />
        <button className="save-button auth-submit" type="submit" disabled={busy}>{busy ? 'Please wait…' : registering ? 'Create account' : 'Sign in'}</button>
        <button className="auth-switch" type="button" onClick={() => onSubmit(null, 'switch', '', '', () => setMode(registering ? 'login' : 'register'))}>
          {registering ? 'Already have an account? Sign in' : 'First time here? Create account'}
        </button>
      </form>
    </main>
  )
}

function Icon({ name, size = 18 }) {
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

const pageHeadings = {
  insights: ['Business Insights', 'Review requests and frequently flagged questions. Callback totals exclude human handoffs.'],
  dashboard: ['Shop setup', 'Update your shop name and frequently asked questions.'],
  preview: ['Chat preview', 'Test your assistant privately with saved answers and your customer catalogue.'],
  knowledge: ['Knowledge Base', 'Add answers, notes or PDFs and choose what customers can see.'],
  knowledgeGaps: ['Knowledge Gaps', 'Review flagged questions and mark them resolved after adding an answer.'],
  catalogue: ['Catalogue', 'Manage your products, services and prices. Choose what customers can see.'],
  widget: ['Embed widget', 'Choose what visitors can ask and install the widget on your site.'],
  leads: ['Leads', 'Review callback requests and reply to visitors who asked for help.'],
  conversation: ['Visitor conversation', 'Reply to a visitor’s request for help.'],
  appointments: ['Appointment requests', 'Review pending appointment requests for your shop.'],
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

function ThemePicker() {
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

function Sidebar({ children }) {
  const drawer = useRef(null)
  const [mobile, setMobile] = useState(() => matchMedia('(max-width: 900px)').matches)

  useEffect(() => {
    const screen = matchMedia('(max-width: 900px)')
    function resize() { setMobile(screen.matches) }
    screen.addEventListener('change', resize)
    return () => screen.removeEventListener('change', resize)
  }, [])

  if (!mobile) return <aside className="sidebar">{children}</aside>

  return (
    <div className="mobile-menu">
      <button className="icon-button" type="button" aria-label="Open navigation" aria-haspopup="dialog"
        onClick={() => drawer.current.showModal()}><Icon name="menu" size={22} /></button>
      <dialog className="drawer" aria-label="Workspace navigation" ref={drawer}
        onClick={(event) => {
          if (event.target === drawer.current || event.target.closest('a')) drawer.current.close()
          if (event.target.closest('.mobile-page-nav button')) {
            drawer.current.close()
            window.scrollTo(0, 0)
            document.querySelector('.page-heading h1')?.focus({ preventScroll: true })
          }
        }}>
        <div className="sidebar">
          <button className="icon-button drawer-close" type="button" aria-label="Close navigation"
            onClick={() => drawer.current.close()}><Icon name="close" size={21} /></button>
          {children}
        </div>
      </dialog>
    </div>
  )
}

function matchesPublication(source) {
  return source.content === source.publishedContent && (!source.fromReply || source.title === source.publishedQuestion)
}

function KnowledgeBasePage({ csrfToken, recordId }) {
  const [sources, setSources] = useState([])
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [pdfFile, setPdfFile] = useState(null)
  const [scanAll, setScanAll] = useState(false)
  const [pdfResult, setPdfResult] = useState(null)
  const [pdfError, setPdfError] = useState('')
  const reviewRef = useRef(null)
  const pdfErrorRef = useRef(null)

  useEffect(() => {
    if (pdfError) pdfErrorRef.current?.scrollIntoView({ block: 'center' })
    if (pdfResult && reviewRef.current) {
      reviewRef.current.open = true
      reviewRef.current.scrollIntoView({ block: 'center' })
    }
  }, [pdfResult, pdfError])
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [deletingId, setDeletingId] = useState('')
  const [updatingId, setUpdatingId] = useState('')
  const [editingSourceId, setEditingSourceId] = useState('')
  const [editTitle, setEditTitle] = useState('')
  const [editContent, setEditContent] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    async function loadSources() {
      try {
        const response = await fetch('/api/knowledge-sources', { signal: controller.signal })
        const payload = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`)
        setSources(payload.sources)
      } catch (loadError) {
        if (loadError.name !== 'AbortError') setError(`Could not load knowledge sources: ${loadError.message}`)
      } finally {
        if (!controller.signal.aborted) setIsLoading(false)
      }
    }
    loadSources()
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!isLoading && recordId) document.getElementById(`source-${recordId}`)?.focus()
  }, [isLoading, recordId])

  async function saveSource(event) {
    event.preventDefault()
    setIsSaving(true)
    setMessage('')
    setError('')
    try {
      const response = await fetch('/api/knowledge-sources', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ title, content }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`)
      setSources((current) => [payload.source, ...current])
      setTitle('')
      setContent('')
      setMessage('Source saved')
    } catch (saveError) {
      setError(`Could not save source: ${saveError.message}`)
    } finally {
      setIsSaving(false)
    }
  }

  async function deleteSource(sourceId) {
    if (!window.confirm('Delete this source, including any published text and draft edits? This cannot be undone.')) return
    setDeletingId(sourceId)
    setMessage('')
    setError('')
    try {
      const response = await fetch(`/api/knowledge-sources/${encodeURIComponent(sourceId)}`, {
        method: 'DELETE',
        headers: { 'X-CSRF-Token': csrfToken },
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`)
      setSources((current) => current.filter((source) => source.id !== sourceId))
      setMessage('Source deleted')
    } catch (deleteError) {
      setError(`Could not delete source: ${deleteError.message}`)
    } finally {
      setDeletingId('')
    }
  }

  function startEditing(source) {
    setEditingSourceId(source.id)
    setEditTitle(source.title)
    setEditContent(source.content)
    setMessage('')
    setError('')
  }

  async function saveSourceEdit(event, sourceId) {
    event.preventDefault()
    setUpdatingId(sourceId)
    setMessage('')
    setError('')
    try {
      const response = await fetch(`/api/knowledge-sources/${encodeURIComponent(sourceId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ title: editTitle, content: editContent }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`)
      setSources((current) => current.map((source) => source.id === sourceId ? payload.source : source))
      setEditingSourceId('')
      if (pdfResult?.id === sourceId) setPdfResult(null)
      setMessage(payload.source.published ? 'Draft updated. Published text is unchanged until you publish edits.' : 'Source updated')
    } catch (editError) {
      setError(`Could not update source: ${editError.message}`)
    } finally {
      setUpdatingId('')
    }
  }

  async function setSourcePublished(source, published) {
    setUpdatingId(source.id)
    setMessage('')
    setError('')
    try {
      const response = await fetch(`/api/knowledge-sources/${encodeURIComponent(source.id)}/publication`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ published, ...(published && source.fromReply ? { title: source.title, content: source.content } : {}) }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`)
      setSources((current) => current.map((item) => item.id === source.id ? payload.source : item))
      setMessage(published ? 'Source published to your widget' : 'Source unpublished from your widget')
    } catch (publishError) {
      setError(`Could not update publication: ${publishError.message}`)
    } finally {
      setUpdatingId('')
    }
  }

  async function uploadPdf(event) {
    event.preventDefault()
    if (!pdfFile) return
    await sendPdf(pdfFile)
  }

  async function replacePdf(source, file) {
    if (!window.confirm('Replace this source’s draft text with the text extracted from this PDF? Any draft edits will be lost. The published widget text will stay unchanged until you publish edits.')) return
    await sendPdf(file, source.id)
  }

  async function sendPdf(file, sourceId = '') {
    const actionId = sourceId || 'new-pdf-source'
    setPdfError('')
    setPdfResult(null)
    setUpdatingId(actionId)
    setMessage('')
    setError('')
    try {
      const response = await fetch(sourceId
        ? `/api/knowledge-sources/${encodeURIComponent(sourceId)}/replace-pdf`
        : '/api/knowledge-sources/upload-pdf', {
        method: sourceId ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/pdf', 'X-CSRF-Token': csrfToken,
          'X-File-Name': encodeURIComponent(file.name),
          ...(scanAll ? { 'X-PDF-OCR': 'all' } : {}),
        },
        body: file,
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`)
      if (sourceId) setSources((current) => current.map((source) => source.id === sourceId ? payload.source : source))
      else setSources((current) => [payload.source, ...current])
      setPdfFile(null)
      const input = document.getElementById('source-pdf')
      if (input) input.value = ''
      if (sourceId && editingSourceId === sourceId) setEditingSourceId('')
      setScanAll(false)
      setPdfResult({ id: payload.source.id, ...payload.extraction })
    } catch (uploadError) {
      setPdfError(`Could not process PDF: ${uploadError.message}`)
    } finally {
      setUpdatingId('')
    }
  }

  return (
    <section className="setup-panel knowledge-panel" id="knowledge-base" aria-labelledby="knowledge-title">
      <div className="section-heading">
        <div className="section-icon"><Icon name="knowledge" size={19} /></div>
        <div><h2 id="knowledge-title">Text, PDFs and visitor Q&A</h2><p>Add shop information for your assistant to reference after checking saved FAQs. Sources stay private until you publish them.</p></div>
      </div>
      {error && <div className="api-alert" role="alert">{error}</div>}
      {message && <p className="knowledge-message" role="status">{message}</p>}
      <form className="knowledge-form" onSubmit={saveSource}>
        <label className="field-label" htmlFor="source-title">Source title</label>
        <input id="source-title" value={title} onChange={(event) => { setTitle(event.target.value); setMessage(''); setError('') }} maxLength={120} placeholder="e.g. Services and prices" required disabled={isSaving} />
        <label className="field-label" htmlFor="source-content">Plain-text information</label>
        <p className="widget-note">You can paste several Q&amp;As here. Start each question with “Q:” and each answer on the next line with “A:”.</p>
        <textarea id="source-content" value={content} onChange={(event) => { setContent(event.target.value); setMessage(''); setError('') }} maxLength={20000} rows={7} placeholder="Add details customers may ask about…" required disabled={isSaving} />
        <div className="knowledge-form-footer"><span>{content.length.toLocaleString()} / 20,000 characters</span><button className="save-button" type="submit" disabled={isSaving || !title.trim() || !content.trim()}>{isSaving ? 'Saving…' : 'Save source'} <span>→</span></button></div>
      </form>
      <form className="knowledge-form pdf-upload-form" onSubmit={uploadPdf}>
        <label className="field-label" htmlFor="source-pdf">Upload a PDF</label>
        <input id="source-pdf" type="file" accept=".pdf,application/pdf" onChange={(event) => { setPdfFile(event.target.files?.[0] || null); setPdfError(''); setError(''); setMessage('') }} disabled={Boolean(updatingId || isLoading || deletingId)} />
        <p className="widget-note">Up to 10 MB, 50 pages and 20,000 characters. We use English OCR on pages without selectable text and discard the PDF after reading it.</p>
        <label className="widget-toggle">
          <input type="checkbox" checked={scanAll} onChange={event => setScanAll(event.target.checked)} disabled={Boolean(updatingId)} />
          <span><strong>Use OCR on every page</strong><small>Try this when an upload or replacement misses text inside images. Scanning can take up to 90 seconds.</small></span>
        </label>
        {pdfError && <div ref={pdfErrorRef} className="api-alert" role="alert">{pdfError}</div>}
        <div className="knowledge-form-footer"><span>{pdfFile ? `${pdfFile.name} · ${(pdfFile.size / (1024 * 1024)).toFixed(1)} MB` : 'PDF sources stay private drafts'}</span><button className="save-button" type="submit" disabled={!pdfFile || Boolean(updatingId || isLoading || deletingId)}>{updatingId === 'new-pdf-source' ? 'Extracting…' : 'Upload PDF'} <span>→</span></button></div>
      </form>
      <div className="knowledge-list" aria-live="polite">
        <div className="knowledge-list-heading"><h3>Your sources</h3><span>{sources.length}</span></div>
        {isLoading && <p className="knowledge-empty">Loading sources…</p>}
        {!isLoading && sources.length === 0 && <p className="knowledge-empty">No sources yet. Paste text or upload a PDF above.</p>}
        {!isLoading && sources.map((source) => (
          <article className="knowledge-source" id={`source-${source.id}`} tabIndex={-1} key={source.id}>
            <div className="knowledge-source-heading"><div>{source.fromReply && <span className="widget-note">Visitor Q&amp;A</span>}<h4>{source.title}</h4><time>{new Date(source.createdAt).toLocaleDateString()}</time><p className="status" data-status={source.published ? 'Published' : 'Private'}>{source.published ? (matchesPublication(source) ? 'Published' : 'Published · draft edits are not live') : 'Private'}</p></div><button className="source-delete" type="button" onClick={() => deleteSource(source.id)} disabled={Boolean(deletingId || updatingId)}>{deletingId === source.id ? 'Deleting…' : 'Delete'}</button></div>
            {pdfResult?.id === source.id && (
              <div className="knowledge-message" role="status">
                <strong>{source.content.length.toLocaleString()} characters</strong>
                {pdfResult.pages && ` from ${pdfResult.pages} ${pdfResult.pages === 1 ? 'page' : 'pages'}`}
                {pdfResult.ocrPages?.length > 0 && ` · OCR on ${pdfResult.ocrPages.length} ${pdfResult.ocrPages.length === 1 ? 'page' : 'pages'}`}
                {pdfResult.emptyPages?.length > 0 && <p>No readable text on pages {pdfResult.emptyPages.join(', ')}.</p>}
                {(!source.published || source.content !== source.publishedContent) && <p>Review the draft and check prices before choosing <strong>{source.published ? 'Publish edits' : 'Publish for widget'}</strong>. {source.published && 'Your previous version is still live.'}</p>}
              </div>
            )}
            <details open={source.fromReply || undefined} ref={pdfResult?.id === source.id ? reviewRef : null} className="knowledge-preview"><summary>{source.fromReply ? 'Owner answer' : 'Preview source'}</summary><p>{source.content}</p></details>
            {source.fromReply && (!source.published || !matchesPublication(source)) && <p className="widget-note">Remove personal details and check that this answer applies to everyone before publishing.</p>}
            {source.published && !matchesPublication(source) && <details className="knowledge-preview"><summary>Currently published text</summary>{source.fromReply && <strong>{source.publishedQuestion}</strong>}<p>{source.publishedContent}</p></details>}
            <div className="knowledge-source-actions">
              {source.published && !matchesPublication(source) && (
                <button className="source-delete" type="button" onClick={() => setSourcePublished(source, false)}
                  disabled={Boolean(deletingId || updatingId || editingSourceId === source.id)}>Unpublish</button>
              )}
              <button className="source-delete" type="button" onClick={() => source.published && matchesPublication(source) ? setSourcePublished(source, false) : setSourcePublished(source, true)} disabled={Boolean(deletingId || updatingId || editingSourceId === source.id)}>{updatingId === source.id ? 'Saving…' : source.published ? (matchesPublication(source) ? 'Unpublish' : 'Publish edits') : 'Publish for widget'}</button>
              <button className="source-delete" type="button" onClick={() => editingSourceId === source.id ? setEditingSourceId('') : startEditing(source)} disabled={Boolean(deletingId || updatingId)}>{editingSourceId === source.id ? 'Cancel edit' : 'Edit source'}</button>
              {!source.fromReply && <label className={`source-delete replace-pdf-label${updatingId ? ' disabled' : ''}`}>{updatingId === source.id ? 'Replacing…' : 'Replace PDF'}<input className="source-file-input" type="file" accept=".pdf,application/pdf" disabled={Boolean(deletingId || updatingId)} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) replacePdf(source, file) }} /></label>}
            </div>
            {editingSourceId === source.id && <form className="knowledge-form knowledge-edit-form" onSubmit={(event) => saveSourceEdit(event, source.id)}>
              <label className="field-label" htmlFor={`edit-source-title-${source.id}`}>{source.fromReply ? 'Visitor question' : 'Source title'}</label>
              <input id={`edit-source-title-${source.id}`} value={editTitle} onChange={(event) => setEditTitle(event.target.value)} maxLength={source.fromReply ? 2000 : 120} required disabled={Boolean(updatingId)} />
              <label className="field-label" htmlFor={`edit-source-content-${source.id}`}>{source.fromReply ? 'Owner answer' : 'Plain-text information'}</label>
              <textarea id={`edit-source-content-${source.id}`} value={editContent} onChange={(event) => setEditContent(event.target.value)} maxLength={20000} rows={5} required disabled={Boolean(updatingId)} />
              <div className="knowledge-form-footer"><span>{editContent.length.toLocaleString()} / 20,000 characters</span><button className="save-button" type="submit" disabled={Boolean(updatingId) || !editTitle.trim() || !editContent.trim()}>{updatingId === source.id ? 'Saving…' : 'Save edits'} <span>→</span></button></div>
            </form>}
          </article>
        ))}
      </div>
    </section>
  )
}

function EmbedWidgetPage({ csrfToken }) {
  const [widgetId, setWidgetId] = useState('')
  const [savedFaqs, setSavedFaqs] = useState([])
  const [enabled, setEnabled] = useState(false)
  const [replyEmailSetup, setReplyEmailSetup] = useState(null)
  const [callbackRequestsEnabled, setCallbackRequestsEnabled] = useState(false)
  const [appointmentRequestsEnabled, setAppointmentRequestsEnabled] = useState(false)
  const [shopTimezone, setShopTimezone] = useState('')
  const [availabilityEnabled, setAvailabilityEnabled] = useState(false)
  const [availabilityStaffName, setAvailabilityStaffName] = useState('')
  const [availabilityServiceName, setAvailabilityServiceName] = useState('')
  const [weeklyWorkingHours, setWeeklyWorkingHours] = useState(defaultWeeklyHours())
  const [selectedFaqIndexes, setSelectedFaqIndexes] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [copied, setCopied] = useState('')
  const copyTimer = useRef()
  useEffect(() => () => window.clearTimeout(copyTimer.current), [])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    async function loadWidgetSettings() {
      try {
        const [shopResponse, widgetResponse] = await Promise.all([
          fetch('/api/shop', { signal: controller.signal }),
          fetch('/api/widget', { signal: controller.signal }),
        ])
        const [shopPayload, widgetPayload] = await Promise.all([
          shopResponse.json().catch(() => ({})),
          widgetResponse.json().catch(() => ({})),
        ])
        if (!shopResponse.ok) throw new Error(shopPayload.error || `Request failed (${shopResponse.status})`)
        if (!widgetResponse.ok) throw new Error(widgetPayload.error || `Request failed (${widgetResponse.status})`)
        setSavedFaqs(normalizeFaqs(shopPayload.shop.faqs))
        setWidgetId(widgetPayload.widget.publicWidgetId)
        setEnabled(widgetPayload.widget.enabled)
        setReplyEmailSetup(widgetPayload.widget.replyEmailSetup)
        setCallbackRequestsEnabled(widgetPayload.widget.callbackRequestsEnabled)
        setAppointmentRequestsEnabled(widgetPayload.widget.appointmentRequestsEnabled)
        setShopTimezone(widgetPayload.widget.timezone || '')
        setAvailabilityEnabled(Boolean(widgetPayload.widget.availabilityEnabled))
        setAvailabilityStaffName(widgetPayload.widget.availabilityStaffName || '')
        setAvailabilityServiceName(widgetPayload.widget.availabilityServiceName || '')
        setWeeklyWorkingHours(defaultWeeklyHours(widgetPayload.widget.weeklyWorkingHours || []))
        setSelectedFaqIndexes(widgetPayload.widget.selectedFaqIndexes)
      } catch (loadError) {
        if (loadError.name !== 'AbortError') setError(`Could not load widget settings: ${loadError.message}`)
      } finally {
        if (!controller.signal.aborted) setIsLoading(false)
      }
    }
    loadWidgetSettings()
    return () => controller.abort()
  }, [])

  function toggleFaq(index) {
    setSelectedFaqIndexes((current) => current.includes(index)
      ? current.filter((selected) => selected !== index)
      : [...current, index].sort((a, b) => a - b))
    setMessage('')
    setError('')
  }

  async function saveSettings(event) {
    event.preventDefault()
    setIsSaving(true)
    setMessage('')
    setError('')
    try {
      const response = await fetch('/api/widget', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ enabled, faqIndexes: selectedFaqIndexes, callbackRequestsEnabled, appointmentRequestsEnabled, timezone: shopTimezone, availabilityEnabled, availabilityStaffName, availabilityServiceName, weeklyWorkingHours }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`)
      setWidgetId(payload.widget.publicWidgetId)
      setEnabled(payload.widget.enabled)
      setCallbackRequestsEnabled(payload.widget.callbackRequestsEnabled)
      setAppointmentRequestsEnabled(payload.widget.appointmentRequestsEnabled)
      setShopTimezone(payload.widget.timezone || '')
      setAvailabilityEnabled(Boolean(payload.widget.availabilityEnabled))
      setAvailabilityStaffName(payload.widget.availabilityStaffName || '')
      setAvailabilityServiceName(payload.widget.availabilityServiceName || '')
      setWeeklyWorkingHours(defaultWeeklyHours(payload.widget.weeklyWorkingHours || []))
      setSelectedFaqIndexes(payload.widget.selectedFaqIndexes)
      setMessage('Widget settings saved')
    } catch (saveError) {
      setError(`Could not save widget settings: ${saveError.message}`)
    } finally {
      setIsSaving(false)
    }
  }

  const embedUrl = widgetId ? `${window.location.origin}/embed/${widgetId}` : ''
  const installScript = widgetId
    ? `<script src="${window.location.origin}/widget.js" data-widget-id="${widgetId}" async></script>`
    : ''
  const snippet = widgetId
    ? `<iframe src="${embedUrl}" title="ShopReply chat" width="360" height="560" loading="lazy" referrerpolicy="no-referrer" style="border:0;border-radius:12px;max-width:100%"></iframe>`
    : ''

  async function copySnippet(value) {
    try {
      await navigator.clipboard.writeText(value)
      window.clearTimeout(copyTimer.current)
      setCopied(value)
      copyTimer.current = window.setTimeout(() => setCopied(''), 1800)
    } catch {
      setError('Could not copy the snippet. Select and copy it from the box below.')
    }
  }

  return (
    <section className="setup-panel widget-panel" id="embed-widget" aria-labelledby="widget-title">
      <div className="section-heading">
        <div className="section-icon"><Icon name="embed" size={19} /></div>
        <div><h2 id="widget-title">Public chat widget</h2><p>Choose the saved FAQs visitors can see. Your private sources and drafts stay private.</p></div>
      </div>
      {error && <div className="api-alert" role="alert">{error}</div>}
      {message && <p className="knowledge-message" role="status">{message}</p>}
      {isLoading ? <p className="knowledge-empty">Loading widget settings…</p> : <>
        <form className="widget-settings-form" onSubmit={saveSettings}>
          <label className="widget-toggle"><input type="checkbox" checked={enabled} onChange={(event) => { setEnabled(event.target.checked); setMessage(''); setError('') }} disabled={isSaving} /><span><strong>Enable public widget</strong><small>Visitors can see published FAQs and approved Knowledge Base answers.</small></span></label>
          <label className="widget-toggle"><input type="checkbox" checked={callbackRequestsEnabled} onChange={(event) => { setCallbackRequestsEnabled(event.target.checked); setMessage(''); setError('') }} disabled={isSaving || !enabled} /><span><strong>Allow callback requests</strong><small>Visitors can submit their contact details for this request only.</small></span></label>
          {callbackRequestsEnabled && replyEmailSetup && <aside className="reply-email-note">
            <strong>Ask a person · Email replies</strong>
            {!replyEmailSetup.ready
              ? <p>Setup incomplete. Run <code>npm.cmd run email:setup</code> in the backend folder, then restart the backend. Check {replyEmailSetup.missing.join(', ')}.</p>
              : <>
                <p>{replyEmailSetup.testSender ? 'Test sender. Only the email address on your Resend account can receive messages.' : 'Email settings are present. Visitors must confirm their address before receiving future replies.'}</p>
                {replyEmailSetup.local && <p>Open email links on the computer running ShopReply.</p>}
              </>}
          </aside>}
          <div className="timezone-field">
            <label className="field-label" htmlFor="shop-timezone">Shop timezone (IANA)</label>
            <input id="shop-timezone" className="widget-timezone-input" value={shopTimezone} onChange={(event) => { setShopTimezone(event.target.value); setMessage(''); setError('') }} placeholder="e.g. Asia/Kolkata" maxLength={100} disabled={isSaving} />
            <p className="widget-note">Appointment dates and times use this timezone. Choose a valid IANA timezone before enabling requests.</p>
          </div>
          <label className="widget-toggle"><input type="checkbox" checked={appointmentRequestsEnabled} onChange={(event) => { setAppointmentRequestsEnabled(event.target.checked); if (!event.target.checked) setAvailabilityEnabled(false); setMessage(''); setError('') }} disabled={isSaving || !enabled || !shopTimezone.trim()} /><span><strong>Allow appointment requests</strong><small>Visitors can request a time; requests remain unconfirmed and start as Pending.</small></span></label>
          <div className="availability-setup">
            <h3>Availability setup</h3>
            <div className="availability-field">
              <label className="field-label" htmlFor="availability-staff">One staff member</label>
              <input id="availability-staff" className="widget-timezone-input" value={availabilityStaffName} maxLength={100} onChange={(event) => setAvailabilityStaffName(event.target.value)} placeholder="e.g. Sam" disabled={isSaving} />
            </div>
            <div className="availability-field">
              <label className="field-label" htmlFor="availability-service">One service · 30 minutes</label>
              <input id="availability-service" className="widget-timezone-input" value={availabilityServiceName} maxLength={120} onChange={(event) => { setAvailabilityServiceName(event.target.value); setMessage(''); setError('') }} placeholder="e.g. Consultation" disabled={isSaving} />
            </div>
            <div className="weekly-hours-list">{weeklyWorkingHours.map((row) => <div className="weekly-hours-row" key={row.dayOfWeek}>
              <label><input type="checkbox" checked={row.enabled} onChange={(event) => setWeeklyWorkingHours((current) => current.map((item) => item.dayOfWeek === row.dayOfWeek ? { ...item, enabled: event.target.checked } : item))} disabled={isSaving} />{weekdayNames[row.dayOfWeek]}</label>
              <select aria-label={`${weekdayNames[row.dayOfWeek]} start time`} value={row.startTime} onChange={(event) => setWeeklyWorkingHours((current) => current.map((item) => item.dayOfWeek === row.dayOfWeek ? { ...item, startTime: event.target.value } : item))} disabled={isSaving || !row.enabled}>{halfHourTimes.map((time) => <option key={time}>{time}</option>)}</select>
              <span>to</span>
              <select aria-label={`${weekdayNames[row.dayOfWeek]} end time`} value={row.endTime} onChange={(event) => setWeeklyWorkingHours((current) => current.map((item) => item.dayOfWeek === row.dayOfWeek ? { ...item, endTime: event.target.value } : item))} disabled={isSaving || !row.enabled}>{halfHourTimes.map((time) => <option key={time}>{time}</option>)}</select>
            </div>)}</div>
            <label className="widget-toggle"><input type="checkbox" checked={availabilityEnabled} onChange={(event) => { setAvailabilityEnabled(event.target.checked); setMessage(''); setError('') }} disabled={isSaving || !enabled || !appointmentRequestsEnabled || !shopTimezone.trim() || !availabilityStaffName.trim() || !availabilityServiceName.trim() || !weeklyWorkingHours.some((row) => row.enabled)} /><span><strong>Use scheduled availability</strong><small>Visitors select future 30-minute {availabilityServiceName.trim() || 'service'} slots. Pending requests do not reserve a slot.</small></span></label>
          </div>
          <div className="widget-faq-list">
            <h3>FAQs to publish</h3>
            {savedFaqs.length === 0 && <p className="knowledge-empty">Save at least one complete FAQ in Shop setup before publishing.</p>}
            {savedFaqs.map((faq, index) => <label className="widget-faq-choice" key={`${index}-${faq.question}`}><input type="checkbox" checked={selectedFaqIndexes.includes(index)} onChange={() => toggleFaq(index)} disabled={isSaving} /><span><strong>{faq.question}</strong><small>{faq.answer}</small></span></label>)}
          </div>
          <div className="form-footer"><span className="save-feedback visible">{enabled ? 'Public widget' : 'Widget disabled'}</span><button className="save-button" type="submit" disabled={isSaving}>{isSaving ? 'Saving…' : 'Save widget settings'} <span>→</span></button></div>
        </form>
        <div className="widget-snippet-section">
          <div className="knowledge-list-heading"><h3>Install script</h3><button type="button" className="source-delete" onClick={() => copySnippet(installScript)} disabled={!installScript}>{copied === installScript ? 'Copied' : 'Copy install script'}</button></div>
          <textarea className="widget-snippet" value={installScript} readOnly aria-label="Website install script" rows={2} />
          <p className="widget-note">Add this line where you want the chat launcher on your website. It loads the chat iframe from this ShopReply origin.</p>
        </div>
        <div className="widget-snippet-section">
          <div className="knowledge-list-heading"><h3>Iframe snippet (fallback)</h3><button type="button" className="source-delete" onClick={() => copySnippet(snippet)} disabled={!snippet}>{copied === snippet ? 'Copied' : 'Copy iframe snippet'}</button></div>
          <textarea className="widget-snippet" value={snippet} readOnly aria-label="Iframe embed snippet" rows={3} />
          <p className="widget-note">This local demo uses the current ShopReply origin. Only the public widget page allows framing.</p>
        </div>
      </>}
    </section>
  )
}

function focusRecord(node) {
  if (!node) return
  node.focus({ preventScroll: true })
  node.scrollIntoView({ block: 'center' })
}

function LeadsPage({ csrfToken, onOpenConversation, recordId }) {
  const [leads, setLeads] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [savingLeadId, setSavingLeadId] = useState('')
  const [statusErrors, setStatusErrors] = useState({})

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/leads', { signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`)
        setLeads(payload.leads || [])
      })
      .catch((loadError) => { if (loadError.name !== 'AbortError') setError(loadError.message) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [])

  async function advanceLead(lead) {
    const status = lead.status === 'New' ? 'Contacted' : 'Closed'
    setSavingLeadId(lead.id)
    setStatusErrors((current) => ({ ...current, [lead.id]: '' }))
    try {
      const response = await fetch(`/api/leads/${lead.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ status }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`)
      setLeads((current) => current.map((item) => item.id === lead.id ? { ...item, status: payload.lead.status, statusUpdatedAt: payload.lead.statusUpdatedAt } : item))
    } catch (statusError) {
      setStatusErrors((current) => ({ ...current, [lead.id]: statusError.message }))
    } finally {
      setSavingLeadId('')
    }
  }

  return <section className="setup-panel leads-panel" aria-labelledby="leads-title">
    <div className="section-heading"><div className="section-icon"><Icon name="leads" size={19} /></div><div><h2 id="leads-title">Visitor requests</h2></div></div>
    {error && <div className="api-alert" role="alert">Could not load callback requests: {error}</div>}
    {loading ? <p className="knowledge-empty">Loading callback requests…</p> : leads.length === 0 ? <p className="knowledge-empty">No callback requests yet.</p> : <div className="leads-list">{leads.map((lead) => <article id={`request-${lead.id}`} className="lead-card" key={lead.id} tabIndex={-1} ref={lead.id === recordId ? focusRecord : null}>
      <div className="lead-heading"><h3>{lead.name}</h3><span className="status" data-status={lead.status}>{lead.status}</span></div>
      {lead.type === 'human_handoff' && <><span className="lead-handoff-label">Needs human help</span><p className="lead-question">{lead.question}</p></>}
      {lead.type === 'human_handoff' && lead.conversationId && <button className="lead-conversation-link" type="button" onClick={() => onOpenConversation(lead.conversationId)}>Open conversation</button>}
      <a href={`tel:${lead.phone}`}>{lead.phone}</a>
      {lead.message && <p>{lead.message}</p>}
      <time dateTime={lead.createdAt}>Requested {new Date(lead.createdAt).toLocaleString()}</time>
      {lead.status !== 'Closed' && <button className="lead-next-action" type="button" disabled={savingLeadId === lead.id} onClick={() => advanceLead(lead)}>{savingLeadId === lead.id ? 'Saving…' : lead.status === 'New' ? 'Mark contacted' : 'Close lead'}</button>}
      {statusErrors[lead.id] && <p className="api-alert" role="alert">Could not update status: {statusErrors[lead.id]}</p>}
      {lead.type === 'callback' && <LeadReview leadId={lead.id} csrfToken={csrfToken} />}
    </article>)}</div>}
  </section>
}

function OwnerConversationPage({ conversationId, csrfToken, onBack, onReview }) {
  const [messages, setMessages] = useState([])
  const [text, setText] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const idempotencyKey = useRef('')
  const [draftId, setDraftId] = useState('')
  const [selection, setSelection] = useState(null)
  const visitors = messages.filter(message => message.sender === 'visitor')
  const latest = messages.at(-1)
  const questionId = selection ?? (latest?.sender === 'visitor' ? latest.id : '')

  async function refresh() {
    try {
      const response = await fetch(`/api/conversations/${conversationId}`)
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || 'Could not load the conversation.')
      setMessages(payload.conversation?.messages || [])
    } catch (loadError) { setError(loadError.message) }
    finally { setLoading(false) }
  }

  useEffect(() => {
    let active = true
    fetch(`/api/conversations/${conversationId}`)
      .then(async (response) => {
        const payload = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(payload.error || 'Could not load the conversation.')
        if (active) setMessages(payload.conversation?.messages || [])
      })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [conversationId])

  async function retryEmail(id) {
    setSending(true)
    setError('')
    try {
      const response = await fetch(`/api/conversations/${conversationId}/messages/${id}/retry-email`, {
        method: 'POST', headers: { 'X-CSRF-Token': csrfToken },
      })
      if (!response.ok) throw new Error()
      await refresh()
    } catch { setError('Could not retry email. Refresh to check its status.') }
    finally { setSending(false) }
  }

  async function send(event) {
    event.preventDefault()
    if (!text.trim() || sending) return
    if (!idempotencyKey.current) idempotencyKey.current = crypto.randomUUID()
    setSending(true)
    setError('')
    try {
      setDraftId('')
      const body = JSON.stringify({ text, questionId: questionId || undefined })
      const sendOnce = async token => {
        const response = await fetch(`/api/conversations/${conversationId}/messages`, {
          method: 'POST', body,
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token, 'Idempotency-Key': idempotencyKey.current },
        })
        return { response, payload: await response.json().catch(() => ({})) }
      }
      const { response, payload } = await sendOnce(csrfToken)
      if (!response.ok) throw new Error(payload.error || 'Could not send the reply.')
      setMessages(payload.conversation?.messages || [])
      setDraftId(payload.draftId || '')
      setSelection(null)
      setText('')
      idempotencyKey.current = ''
    } catch (sendError) { setError(sendError.message) }
    finally { setSending(false) }
  }

  return <div className="conversation-layout">
    <section className="setup-panel owner-conversation-panel" aria-label="Visitor conversation">
      <div className="conversation-toolbar"><button type="button" className="lead-conversation-link" onClick={onBack}>← Back to leads</button><button type="button" className="lead-next-action" onClick={() => { setLoading(true); setError(''); refresh() }} disabled={loading || sending}>{loading ? 'Refreshing…' : 'Refresh'}</button></div>
      {error && <div className="api-alert" role="alert">{error}</div>}
      <div className="owner-conversation-messages" aria-live="polite">{loading && !messages.length ? <p className="knowledge-empty">Loading conversation…</p> : messages.map((message) => <article className={`owner-conversation-message ${message.sender}`} key={message.id}><div><strong>{message.sender === 'owner' ? 'You' : 'Visitor'}</strong><time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleString()}</time></div><p>{message.text}</p>
        {message.sender === 'owner' && <small>
          {({ pending: 'Email pending', failed: 'Email failed', sent: 'Email accepted by provider' })[message.emailStatus] || 'Email not enabled'}
          {message.canRetryEmail && <button type="button" className="lead-conversation-link" disabled={sending} onClick={() => retryEmail(message.id)}>Retry email</button>}
        </small>}
      </article>)}</div>
      {draftId && <div className="knowledge-message" role="status">
        Reply sent. Saved as a private Q&amp;A.{' '}
        <button type="button" className="lead-conversation-link" onClick={() => onReview(draftId)}>Review in Knowledge Base →</button>
      </div>}
      <form className="owner-conversation-form" onSubmit={send}>
        <label htmlFor="owner-reply">Reply</label>
        <textarea id="owner-reply" maxLength={2000} rows={3} value={text}
          onChange={event => { idempotencyKey.current = ''; setText(event.target.value) }}
          placeholder="Write a plain-text reply…" disabled={sending} />
        {visitors.length > 0 && <label className="widget-toggle">
          <input type="checkbox" checked={Boolean(questionId)} disabled={sending || loading}
            onChange={event => { idempotencyKey.current = ''; setSelection(event.target.checked ? visitors.at(-1).id : '') }} />
          <span><strong>Save Q&amp;A to Knowledge Base</strong>
            <small>Private until you publish. Uncheck for personal replies.</small>
          </span>
        </label>}
        {questionId && visitors.length > 1 && <>
          <label htmlFor="reply-question">Question to save</label>
          <select id="reply-question" value={questionId} disabled={sending || loading}
            onChange={event => { idempotencyKey.current = ''; setSelection(event.target.value) }}>
            {visitors.map(item => <option key={item.id} value={item.id}>{item.text}</option>)}
          </select>
        </>}
        <button className="save-button" type="submit" disabled={!text.trim() || sending || loading}>{sending ? 'Sending…' : 'Send reply'}</button>
      </form>
    </section>
    <ConversationSummary key={conversationId} conversationId={conversationId} csrfToken={csrfToken} disabled={loading || !messages.length} />
  </div>
}

function AppointmentRequestsPage({ csrfToken, recordId }) {
  const [requests, setRequests] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [savingRequestId, setSavingRequestId] = useState('')
  const [decisionErrors, setDecisionErrors] = useState({})
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/appointment-requests', { signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`)
        setRequests(payload.requests || [])
      })
      .catch((loadError) => { if (loadError.name !== 'AbortError') setError(loadError.message) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [])
  async function retryAppointmentEmail(item) {
    setSavingRequestId(item.id)
    setDecisionErrors(current => ({ ...current, [item.id]: '' }))
    try {
      const response = await fetch(`/api/appointment-requests/${item.id}/retry-email`, {
        method: 'POST', headers: { 'X-CSRF-Token': csrfToken },
      })
      if (!response.ok) throw new Error()
      const { request } = await response.json()
      setRequests(current => current.map(row => row.id === item.id ? { ...row, ...request } : row))
    } catch {
      setDecisionErrors(current => ({ ...current, [item.id]: 'Decision saved. Refresh to check email delivery.' }))
    } finally { setSavingRequestId('') }
  }
  async function decideRequest(item, status) {
    setSavingRequestId(item.id)
    setDecisionErrors((current) => ({ ...current, [item.id]: '' }))
    try {
      const response = await fetch(`/api/appointment-requests/${item.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ status }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`)
      setRequests((current) => current.map((requestItem) => requestItem.id === item.id
        ? { ...requestItem, ...payload.request }
        : requestItem))
    } catch (decisionError) {
      setDecisionErrors((current) => ({ ...current, [item.id]: decisionError.message }))
    } finally {
      setSavingRequestId('')
    }
  }
  return <section className="setup-panel leads-panel" aria-labelledby="appointments-title">
    <div className="section-heading"><div className="section-icon"><Icon name="calendar" size={19} /></div><div><h2 id="appointments-title">Booking decisions</h2><p>Confirming a scheduled appointment reserves its slot. Confirming a request-only appointment records your decision.</p></div></div>
    {error && <div className="api-alert" role="alert">Could not load appointment requests: {error}</div>}
    {loading ? <p className="knowledge-empty">Loading appointment requests…</p> : requests.length === 0 ? <p className="knowledge-empty">No appointment requests yet.</p> : <div className="leads-list">{requests.map((item) => <article id={`request-${item.id}`} className="lead-card" key={item.id} tabIndex={-1} ref={item.id === recordId ? focusRecord : null}>
      <div className="lead-heading"><h3>{item.service}</h3><span className="status" data-status={item.status}>{item.status}{item.status === 'Confirmed' && !item.availabilityManaged ? ' · recorded decision' : ''}</span></div>
      <p>{new Date(item.preferredAt).toLocaleString(undefined, { timeZone: item.timezone, dateStyle: 'medium', timeStyle: 'short' })} ({item.timezone})</p>
      <p>{item.name} · <a href={`tel:${item.phone}`}>{item.phone}</a></p>
      <time dateTime={item.createdAt}>Requested {new Date(item.createdAt).toLocaleString()}</time>
      {item.emailStatus && <p role="status">
        {({ verified: 'Email verified', unverified: 'Awaiting email verification', expired: 'Email verification expired',
          sent: 'Email accepted by provider', pending: 'Email pending', failed: 'Email failed' })[item.emailStatus]}
        {item.canRetryEmail && <button type="button" className="lead-conversation-link" disabled={savingRequestId === item.id} onClick={() => retryAppointmentEmail(item)}>Retry email</button>}
      </p>}
      {item.status === 'Pending' && <div className="appointment-actions">
        <button className="lead-next-action" type="button" disabled={savingRequestId === item.id} onClick={() => decideRequest(item, 'Confirmed')}>{savingRequestId === item.id ? 'Saving…' : 'Confirm'}</button>
        <button className="appointment-decline-action" type="button" disabled={savingRequestId === item.id} onClick={() => decideRequest(item, 'Declined')}>{savingRequestId === item.id ? 'Saving…' : 'Decline'}</button>
      </div>}
      {decisionErrors[item.id] && <p className="api-alert" role="alert">{item.status === 'Pending' && 'Could not save decision: '}{decisionErrors[item.id]}</p>}
    </article>)}</div>}
  </section>
}

function ShopWarnings({ savedFaqs }) {
  const [warnings, setWarnings] = useState([])
  useEffect(() => {
    const controller = new AbortController()
    async function check() {
      try {
        const response = await fetch('/api/shop/warnings', { signal: controller.signal })
        if (!response.ok) throw new Error()
        const data = await response.json()
        if (!controller.signal.aborted) setWarnings(data.warnings)
      } catch {
        if (!controller.signal.aborted) setWarnings(['Could not check saved information. Refresh to try again.'])
      }
    }
    check()
    return () => controller.abort()
  }, [savedFaqs])
  if (!warnings.length) return null
  return <aside className="api-alert" aria-live="polite">
    <strong>Review saved shop information</strong>
    <ul>{warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>
  </aside>
}

function App() {
  const [user, setUser] = useState(null)
  useEffect(() => {
    setOwnerEmail(user?.email)
    const updateToken = event => setCsrfToken(event.detail)
    window.addEventListener('shopreply-token', updateToken)
    return () => window.removeEventListener('shopreply-token', updateToken)
  }, [user])
  const [authChecked, setAuthChecked] = useState(false)
  const [csrfToken, setCsrfToken] = useState('')
  const [authError, setAuthError] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [{ activePage, recordId }, navigate] = useState({ activePage: 'dashboard' })
  function setActivePage(page, target) {
    navigate({ activePage: page, recordId: target })
  }
  const [activeConversationId, setActiveConversationId] = useState('')
  const [draftName, setDraftName] = useState('')
  const [draftFaqs, setDraftFaqs] = useState(emptyFaqs)
  const [savedName, setSavedName] = useState('')
  const [savedFaqs, setSavedFaqs] = useState([])
  const [saveMessage, setSaveMessage] = useState('')
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [question, setQuestion] = useState('')
  const [useAgentPreview, setUseAgentPreview] = useState(false)
  const [appointmentOffer, setAppointmentOffer] = useState(null)
  const [appointmentSent, setAppointmentSent] = useState(false)
  const [handoff, setHandoff] = useState(null)
  const handoffOpen = handoff?.status === 'open'
  const [knowledgeGap, setKnowledgeGap] = useState(null)
  const gapReviewOpen = knowledgeGap?.status === 'reviewing'
  const currentAppointmentOffer = useRef(null)
  const previewRequest = useRef(null)
  const { chatId, resetChat } = useChatMemory()
  const [messages, setMessages] = useState([
    { role: 'assistant', text: 'Hi there! 👋 I’m your shop assistant. What can I help you with today?' },
  ])
  const [isTyping, setIsTyping] = useState(false)

  useEffect(() => {
    let active = true
    async function checkSession() {
      try {
        const csrfResponse = await fetch('/api/auth/csrf')
        const csrfPayload = await csrfResponse.json()
        if (!csrfResponse.ok) throw new Error(csrfPayload.error || 'Could not start a secure session.')
        const meResponse = await fetch('/api/auth/me')
        const mePayload = await meResponse.json()
        if (!meResponse.ok) throw new Error(mePayload.error || 'Could not check your session.')
        if (active) {
          setCsrfToken(csrfPayload.csrfToken)
          setUser(mePayload.user)
        }
      } catch (error) {
        if (active) setAuthError(`Could not connect to ShopReply: ${error.message}`)
      } finally {
        if (active) setAuthChecked(true)
      }
    }
    checkSession()
    return () => { active = false }
  }, [])

  const hasUnsavedChanges = (draftName.trim() || 'Your shop') !== savedName || JSON.stringify(normalizeFaqs(draftFaqs)) !== JSON.stringify(savedFaqs)

  useEffect(() => {
    const controller = new AbortController()

    async function loadShop() {
      try {
        const response = await fetch('/api/shop', { signal: controller.signal })
        const payload = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`)

        const shop = payload.shop
        const faqs = normalizeFaqs(shop.faqs)
        setSavedName(shop.shopName)
        setSavedFaqs(faqs)
        setDraftName(shop.shopName)
        setDraftFaqs(fitFaqSlots(faqs))
      } catch (error) {
        if (error.name !== 'AbortError') setLoadError(`Could not load shop settings: ${error.message}`)
      } finally {
        if (!controller.signal.aborted) setIsLoading(false)
      }
    }

    if (authChecked && user) loadShop()
    else if (authChecked) setIsLoading(false)
    return () => controller.abort()
  }, [authChecked, user])

  async function refreshCsrf() {
    const response = await fetch('/api/auth/csrf')
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(payload.error || 'Could not refresh your security token.')
    setCsrfToken(payload.csrfToken)
    return payload.csrfToken
  }

  async function authenticate(event, mode, email, password, switchMode) {
    if (mode === 'switch') { switchMode(); return }
    event?.preventDefault()
    setAuthBusy(true)
    setAuthError('')
    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ email, password }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`)
      await refreshCsrf()
      setUser(payload.user)
      setActivePage('dashboard')
      setActiveConversationId('')
      setAuthError('')
      setLoadError('')
      setSaveError('')
      setSaveMessage('')
      setDraftName('')
      setDraftFaqs(emptyFaqs())
      setSavedName('')
      setSavedFaqs([])
      setMessages([{ role: 'assistant', text: 'Hi there! 👋 I’m your shop assistant. What can I help you with today?' }])
      resetChat()
      setUseAgentPreview(false)
      setIsLoading(true)
    } catch (error) {
      setAuthError(error.message)
    } finally {
      setAuthBusy(false)
    }
  }

  async function signOut() {
    previewRequest.current?.abort()
    setAuthError('')
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST', headers: { 'X-CSRF-Token': csrfToken } })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`)
    } catch (error) {
      setAuthError(`Could not confirm sign out. Please try again. ${error.message}`)
      return
    }
    setUser(null)
    setActivePage('dashboard')
    setActiveConversationId('')
    setAuthError('')
    setDraftName('')
    setDraftFaqs(emptyFaqs())
    setSavedName('')
    setSavedFaqs([])
    setMessages([{ role: 'assistant', text: 'Hi there! 👋 I’m your shop assistant. What can I help you with today?' }])
    resetChat()
    setUseAgentPreview(false)
    currentAppointmentOffer.current = null
    setAppointmentOffer(null)
    setAppointmentSent(false)
    setHandoff(null)
    setKnowledgeGap(null)
    setQuestion('')
    setSaveMessage('')
    setSaveError('')
    setLoadError('')
    setIsTyping(false)
    setIsLoading(false)
    try { await refreshCsrf() } catch (error) { setAuthError(`Could not start a secure sign-in: ${error.message}`) }
  }

  function updateFaq(index, field, value) {
    setDraftFaqs((current) => current.map((faq, faqIndex) => (
      faqIndex === index ? { ...faq, [field]: value } : faq
    )))
    setSaveMessage('')
    setSaveError('')
  }

  async function saveSettings(event) {
    event.preventDefault()
    setIsSaving(true)
    setSaveMessage('')
    setSaveError('')

    try {
      const response = await fetch('/api/shop', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ shopName: draftName, faqs: draftFaqs }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`)

      const shop = payload.shop
      const faqs = normalizeFaqs(shop.faqs)
      setLoadError('')
      setSavedName(shop.shopName)
      setSavedFaqs(faqs)
      setDraftName(shop.shopName)
      setDraftFaqs(fitFaqSlots(faqs))
      setSaveMessage('Your changes are saved')
    } catch (error) {
      setSaveError(`Could not save changes: ${error.message}`)
    } finally {
      setIsSaving(false)
    }
  }

  function startPreviewChat() {
    resetChat()
    setMessages(current => current.slice(0, 1))
    setQuestion('')
    setHandoff(null)
    setKnowledgeGap(null)
    setAppointmentSent(false)
  }

  async function sendQuestion(event, presetQuestion) {
    event?.preventDefault()
    const submitted = (presetQuestion ?? question).trim()
    if (!submitted || isTyping || appointmentOffer || handoffOpen || gapReviewOpen) return

    setMessages((current) => [...current, { role: 'user', text: submitted }])
    setQuestion('')
    setIsTyping(true)
    setAppointmentSent(false)
    setHandoff(null)
    setKnowledgeGap(null)
    const controller = new AbortController()
    previewRequest.current = controller

    try {
      const response = await fetch('/api/chat/preview', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ question: submitted, chatId: chatId(), ...(useAgentPreview ? { agentMode: true } : {}) }),
      })
      const payload = await response.json().catch(() => ({}))
      if (controller.signal.aborted) return
      if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`)
      const language = Object.hasOwn(privatePreviewReceipts, payload.replyLanguage) ? payload.replyLanguage : 'en'
      setMessages((current) => [...current, { role: 'assistant', language, catalogue: payload.catalogue, text: payload.agentMessage ? `${payload.answer}\n\n${payload.agentMessage}` : payload.answer }])
      if (useAgentPreview && payload.handoffOffered === true) {
        setHandoff({ question: submitted, language, idempotencyKey: crypto.randomUUID(), status: 'offered' })
      }
      if (useAgentPreview && typeof payload.knowledgeGapOffer === 'string') {
        setKnowledgeGap({ question: submitted, token: payload.knowledgeGapOffer, status: 'offered' })
      }
      if (useAgentPreview && payload.appointmentOffer) {
        const offer = { ...payload.appointmentOffer, language, idempotencyKey: crypto.randomUUID() }
        currentAppointmentOffer.current = offer
        setAppointmentOffer(offer)
      }
    } catch (error) {
      if (!controller.signal.aborted) setMessages((current) => [...current, { role: 'assistant', text: `Could not load an answer: ${error.message}` }])
    } finally {
      if (previewRequest.current === controller) {
        previewRequest.current = null
        setIsTyping(false)
      }
    }
  }

  function closeAppointmentOffer(offer, sent = false) {
    if (currentAppointmentOffer.current !== offer) return
    currentAppointmentOffer.current = null
    setAppointmentOffer(null)
    setAppointmentSent(sent ? offer.language : false)
  }

  if (!authChecked) return <main className="auth-screen"><div className="auth-card">Connecting securely…</div></main>
  if (!user) return <SignIn busy={authBusy} error={authError} onSubmit={authenticate} />

  const [pageTitle, pageSubtitle] = pageHeadings[activePage]
  const reviewInProgress = Boolean(appointmentOffer) || handoffOpen || gapReviewOpen

  return (
    <div className="app-shell">
      <Sidebar>
        <a className="brand" href="#top" aria-label="ShopReply home">
          <span className="brand-mark"><Icon name="shop" size={19} /></span>
          <span>ShopReply</span>
        </a>

        <div className="workspace-switcher">
          <span className="workspace-avatar" aria-hidden="true">{savedName.slice(0, 1).toUpperCase()}</span>
          <span className="workspace-copy"><small>Workspace</small><strong>{savedName}</strong></span>
        </div>

        <nav className="side-nav" aria-label="Main navigation">
          <span className="nav-label">Manage shop</span>
          <a href="#setup" onClick={() => setActivePage('dashboard')} className={`nav-item ${activePage === 'dashboard' ? 'active' : ''}`}><span className="nav-icon"><Icon name="shop" /></span>Shop setup</a>
          <a href="#preview" onClick={() => setActivePage('preview')} className={activePage === 'preview' ? 'nav-item active' : 'nav-item'}><span className="nav-icon"><Icon name="chat" /></span>Chat preview</a>
          <a href="#knowledge-base" onClick={() => setActivePage('knowledge')} className={`nav-item ${activePage === 'knowledge' ? 'active' : ''}`}><span className="nav-icon"><Icon name="knowledge" /></span>Knowledge Base</a>
          <a href="#knowledge-gaps" onClick={() => setActivePage('knowledgeGaps')} className={`nav-item ${activePage === 'knowledgeGaps' ? 'active' : ''}`}><span className="nav-icon"><Icon name="gaps" /></span>Knowledge Gaps</a>
          <a href="#catalogue" onClick={() => setActivePage('catalogue')} className={`nav-item ${activePage === 'catalogue' ? 'active' : ''}`}><span className="nav-icon"><Icon name="catalogue" /></span>Catalogue</a>
          <a href="#embed-widget" onClick={() => setActivePage('widget')} className={`nav-item ${activePage === 'widget' ? 'active' : ''}`}><span className="nav-icon"><Icon name="embed" /></span>Embed widget</a>
          <span className="nav-label">Customers</span>
          <a href="#leads" onClick={() => setActivePage('leads')} className={`nav-item ${['leads', 'conversation'].includes(activePage) ? 'active' : ''}`}><span className="nav-icon"><Icon name="leads" /></span>Leads</a>
          <a href="#appointment-requests" onClick={() => setActivePage('appointments')} className={`nav-item ${activePage === 'appointments' ? 'active' : ''}`}><span className="nav-icon"><Icon name="calendar" /></span>Appointment requests</a>
          <button type="button" onClick={() => setActivePage('insights')} className={`nav-item ${activePage === 'insights' ? 'active' : ''}`}><span className="nav-icon"><Icon name="insights" /></span>Insights</button>
        </nav>

        <nav className="mobile-page-nav" aria-label="Dashboard pages">
          <button type="button" className={activePage === 'dashboard' ? 'active' : ''} onClick={() => setActivePage('dashboard')}><Icon name="shop" />Shop setup</button>
          <button type="button" className={activePage === 'preview' ? 'active' : ''} onClick={() => setActivePage('preview')}><Icon name="chat" />Chat preview</button>
          <button type="button" className={activePage === 'knowledge' ? 'active' : ''} onClick={() => setActivePage('knowledge')}><Icon name="knowledge" />Knowledge Base</button>
          <button type="button" className={activePage === 'knowledgeGaps' ? 'active' : ''} onClick={() => setActivePage('knowledgeGaps')}><Icon name="gaps" />Knowledge Gaps</button>
          <button type="button" className={activePage === 'catalogue' ? 'active' : ''} onClick={() => setActivePage('catalogue')}><Icon name="catalogue" />Catalogue</button>
          <button type="button" className={activePage === 'widget' ? 'active' : ''} onClick={() => setActivePage('widget')}><Icon name="embed" />Embed widget</button>
          <button type="button" className={['leads', 'conversation'].includes(activePage) ? 'active' : ''} onClick={() => setActivePage('leads')}><Icon name="leads" />Leads</button>
          <button type="button" className={activePage === 'appointments' ? 'active' : ''} onClick={() => setActivePage('appointments')}><Icon name="calendar" />Appointments</button>
          <button type="button" className={activePage === 'insights' ? 'active' : ''} onClick={() => setActivePage('insights')}><Icon name="insights" />Insights</button>
        </nav>

        <div className="sidebar-bottom">
          <a className="sidebar-tip" href="#setup" onClick={() => setActivePage('dashboard')}><Icon name="plus" size={16} />Set up your FAQs</a>
          <button className="profile-button" type="button" onClick={signOut} aria-label={`Sign out ${user.email}`}>
            <span className="profile-avatar">{user.email.slice(0, 1).toUpperCase()}</span>
            <span><strong>{user.email}</strong><small>Shop owner</small></span>
            <span className="profile-more"><Icon name="logout" size={16} /> Sign out</span>
          </button>
        </div>
      </Sidebar>

      <main className="main-content" id="top">
        <header className="topbar">
          <div className="breadcrumb"><span>Workspace</span><Icon name="chevron" size={14} /><strong>{pageTitle}</strong></div>
          <div className={`topbar-right ${hasUnsavedChanges ? 'unsaved' : ''} ${loadError ? 'has-error' : ''}`}><span className="status-dot" /> {isLoading ? 'Loading shop data' : loadError ? 'Shop data unavailable' : hasUnsavedChanges ? 'Unsaved changes' : 'All changes saved'}</div>
          <OwnerNotifications csrfToken={csrfToken} email={user.email} onOpen={({ kind, id }) => {
            if (kind === 'conversation') {
              setActiveConversationId(id)
              setActivePage('conversation')
              window.scrollTo(0, 0)
            } else if (recordId === id) {
              focusRecord(document.getElementById(`request-${id}`))
            } else setActivePage(kind === 'appointment' ? 'appointments' : 'leads', id)
          }} />
          <ThemePicker />
        </header>

        <div className="page-content">
          <section className="page-heading">
            <div>
              <h1 tabIndex={-1}>{pageTitle}</h1>
              <p className="page-subtitle">{pageSubtitle}</p>
            </div>
            {activePage === 'dashboard' && <div className="form-footer">
              <span className={`save-feedback ${saveMessage ? 'visible' : ''}`} aria-live="polite"><Icon name="check" size={15} />{saveMessage}</span>
              <button className="save-button" type="submit" form="shop-details" disabled={isLoading || isSaving}>{isSaving ? 'Saving…' : 'Save changes'} <span>→</span></button>
            </div>}
          </section>

          {authError && <div className="api-alert" role="alert">{authError}</div>}
          {activePage === 'dashboard' && (loadError || saveError) && <div className="api-alert" role="alert">{[loadError, saveError].filter(Boolean).join(' ')}</div>}
          {activePage === 'dashboard' && !isLoading && !loadError && <ShopWarnings savedFaqs={savedFaqs} />}

          {activePage === 'insights' ? <InsightsPage /> : activePage === 'knowledgeGaps' ? <KnowledgeGapsPage csrfToken={csrfToken} /> : activePage === 'catalogue' ? <CataloguePage csrfToken={csrfToken} /> : activePage === 'knowledge' ? <KnowledgeBasePage recordId={recordId} csrfToken={csrfToken} /> : activePage === 'widget' ? <EmbedWidgetPage csrfToken={csrfToken} /> : activePage === 'leads' ? <LeadsPage key={recordId} recordId={recordId} csrfToken={csrfToken} onOpenConversation={(id) => { setActiveConversationId(id); setActivePage('conversation') }} /> : activePage === 'conversation' ? <OwnerConversationPage onReview={id => setActivePage('knowledge', id)} key={activeConversationId} conversationId={activeConversationId} csrfToken={csrfToken} onBack={() => setActivePage('leads')} /> : activePage === 'appointments' ? <AppointmentRequestsPage key={recordId} recordId={recordId} csrfToken={csrfToken} /> : activePage === 'dashboard' ? (
            <section className="setup-panel" id="setup" aria-labelledby="setup-title">
              <div className="section-heading shop-identity">
                <span className="brand-mark" aria-hidden="true"><Icon name="shop" size={25} /></span>
                <div><h2 id="setup-title">{draftName.trim() || 'Your shop'}</h2><p>Shop details</p></div>
              </div>

              <form id="shop-details" onSubmit={saveSettings}>
                <label className="field-label" htmlFor="shop-name">Shop name</label>
                <div className="shop-name-field">
                  <span className="shop-name-icon"><Icon name="shop" size={17} /></span>
                  <input id="shop-name" value={draftName} onChange={(event) => { setDraftName(event.target.value); setSaveMessage(''); setSaveError('') }} placeholder="Your business name" required disabled={isLoading} />
                </div>

                <div className="faq-heading">
                  <div><h3>Frequently asked questions</h3></div>
                </div>

                <div className="faq-list">
                  {draftFaqs.map((faq, index) => (
                    <fieldset className="faq-card" key={index}>
                      <legend>Question {index + 1}</legend>
                      <label className="visually-hidden" htmlFor={`question-${index}`}>Question {index + 1}</label>
                      <input id={`question-${index}`} className="faq-question" value={faq.question} onChange={(event) => updateFaq(index, 'question', event.target.value)} placeholder="Type a customer question" disabled={isLoading} />
                      <label className="visually-hidden" htmlFor={`answer-${index}`}>Answer {index + 1}</label>
                      <textarea id={`answer-${index}`} value={faq.answer} onChange={(event) => updateFaq(index, 'answer', event.target.value)} placeholder="Write a helpful answer..." rows="2" disabled={isLoading} />
                      <span className="character-count">{faq.answer.length} characters</span>
                    </fieldset>
                  ))}
                </div>
              </form>
            </section>
          ) : (
            <section className="preview-panel" id="preview" aria-labelledby="preview-title">
              <div className="preview-heading">
                <h2 id="preview-title">Test conversation</h2>
                <label className="agent-preview-toggle"><input type="checkbox" checked={useAgentPreview} disabled={isTyping || reviewInProgress} onChange={(event) => {
                  setUseAgentPreview(event.target.checked)
                  startPreviewChat()
                }} aria-label="Use the opt-in agent preview" /> Agent preview</label>
              </div>
              {appointmentOffer && <AssistedAppointmentRequest offer={appointmentOffer} csrfToken={csrfToken}
                onCancel={() => closeAppointmentOffer(appointmentOffer)} onSent={() => closeAppointmentOffer(appointmentOffer, true)} />}
              {appointmentSent && <p className="assisted-appointment" role="status" lang={appointmentSent}>{privatePreviewReceipts[appointmentSent].appointment}</p>}
              {handoff?.status === 'offered' && !reviewInProgress && <div className="assisted-handoff">
                <button className="public-callback-trigger" type="button" onClick={() => setHandoff({ ...handoff, status: 'open' })}>Ask a person</button>
              </div>}
              {handoffOpen && <AssistedHandoffRequest offer={handoff} csrfToken={csrfToken}
                onCancel={() => setHandoff({ ...handoff, status: 'offered' })}
                onSent={() => setHandoff((current) => current?.idempotencyKey === handoff.idempotencyKey ? { status: 'sent', language: handoff.language } : current)} />}
              {handoff?.status === 'sent' && <p className="assisted-handoff" role="status" lang={handoff.language}>{privatePreviewReceipts[handoff.language].handoff}</p>}
              {knowledgeGap?.status === 'offered' && !reviewInProgress && <div className="assisted-handoff">
                <button className="public-callback-trigger" type="button" onClick={() => setKnowledgeGap({ ...knowledgeGap, status: 'reviewing' })}>Flag knowledge gap</button>
              </div>}
              {gapReviewOpen && <KnowledgeGapReview offer={knowledgeGap} csrfToken={csrfToken}
                onCancel={() => setKnowledgeGap({ ...knowledgeGap, status: 'offered' })}
                onSaved={() => setKnowledgeGap((current) => current?.token === knowledgeGap.token ? { status: 'saved' } : current)} />}
              {knowledgeGap?.status === 'saved' && <p className="assisted-handoff" role="status">Knowledge gap saved.</p>}

              <div className="chat-widget" aria-label="Customer chat preview">
                <div className="chat-header">
                  <div className="bot-avatar"><Icon name="chat" size={17} /></div>
                  <div className="bot-name"><strong>{savedName || 'Your shop'}</strong><span><i /> We’re here to help</span></div>
                  {messages.length > 1 && <button className="new-chat" type="button" disabled={isTyping || reviewInProgress} onClick={startPreviewChat}>New chat</button>}
                </div>
                <ChatMessages className="chat-messages" messages={messages} pending={isTyping}>
                  {messages.map((message, index) => (
                    <div className={`message-row ${message.role}`} key={`${index}-${message.role}`}>
                      {message.role === 'assistant' && <span className="message-avatar"><Icon name="chat" size={12} /></span>}
                      {message.catalogue ? <CatalogueResults catalogue={message.catalogue} /> : <div className="message-bubble" lang={message.language}>{message.text}</div>}
                    </div>
                  ))}
                  {isTyping && <div className="message-row assistant"><span className="message-avatar"><Icon name="chat" size={12} /></span><div className="message-bubble typing"><i /><i /><i /></div></div>}
                </ChatMessages>
                <div className="suggested-questions"><span>Try asking</span><div className="suggestion-list"><button type="button" disabled={reviewInProgress || isTyping} onClick={event => sendQuestion(event, 'Show me the catalogue')}>Show catalogue</button>{savedFaqs.filter((faq) => faq.question).slice(0, 2).map((faq, index) => <button type="button" key={`${index}-${faq.question}`} disabled={reviewInProgress} onClick={(event) => sendQuestion(event, faq.question)}>{faq.question}</button>)}</div></div>
                <form className="chat-input" onSubmit={sendQuestion}>
                  <input value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Ask us anything..." aria-label="Type a customer question" disabled={isLoading || Boolean(loadError) || reviewInProgress} />
                  <button type="submit" disabled={!question.trim() || isTyping || isLoading || Boolean(loadError) || reviewInProgress} aria-label="Send message"><Icon name="send" size={17} /></button>
                </form>
              </div>
              <p className="preview-note">Standard preview uses saved FAQs, Knowledge Base drafts and items visible to customers.</p>
            </section>
          )}

          <footer className="page-footer"><span>© 2025 ShopReply</span></footer>
        </div>
      </main>
    </div>
  )
}

export default App
