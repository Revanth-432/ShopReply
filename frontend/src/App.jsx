import { ownerFetch as fetch, setOwnerEmail } from './ownerFetch.js'
import { useChatMemory } from './useChatMemory.js'
import { CatalogueResults, ChatMessages } from './ChatMessages.jsx'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import AssistedAppointmentRequest from './AssistedAppointmentRequest.jsx'
import AssistedHandoffRequest from './AssistedHandoffRequest.jsx'
import CataloguePage from './CataloguePage.jsx'
import ConversationSummary from './ConversationSummary.jsx'
import InsightsPage from './InsightsPage.jsx'
import { Sculpture, Logo } from './Brand.jsx'
import { Onboarding, OwnerNavbar } from './Workspace.jsx'
import { Drawer, Icon, Loading, ThemePicker, Tile } from './Interface.jsx'
import FaqEditor from './FaqEditor.jsx'
import { CustomerBoard } from './CustomerBoard.jsx'
import './Copper.css'
import { copyrightYear, pageFor, routes } from './workspaceData.js'
import LeadReview from './LeadReview.jsx'
import KnowledgeGapsPage, { KnowledgeGapReview } from './KnowledgeGapsPage.jsx'
import './Workspace.css'
import { AuthExperience, AuthIcon } from './AuthExperience.jsx'

const Landing = lazy(() => import('./Landing.jsx'))
const versionHeader = 'X-ShopReply-Shop-Version'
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

function SignIn({ mode, busy, error, onSubmit }) {
  const [confirmation, confirm] = useState('')
  const [showConfirm, toggle] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [visible, setVisible] = useState(false)
  const registering = mode === 'register'
  function switchMode() {
    onSubmit(null, 'switch', '', '', () => {
      setVisible(false)
      confirm('')
      toggle(false)
      window.location.hash = registering ? 'login' : 'register'
    })
  }

  return (
    <AuthExperience registering={registering} themePicker={<ThemePicker />}>
      <form className="sr-form" aria-busy={busy} onSubmit={(event) => onSubmit(event, mode, email, password)}>
        <h1 key={mode} id="sr-auth-title">{registering ? 'Create your account.' : 'Welcome back.'}</h1>
        <p>{registering ? 'Bring your answers, enquiries and appointments together.' : 'Sign in to manage your shop and reply to customers.'}</p>
        {error && <div className="auth-error" role="alert">{error}</div>}
        <label htmlFor="auth-email">Email</label>
        <div className="sr-field">
          <input id="auth-email" type="email" autoComplete="email" placeholder="name@example.com" required value={email} onChange={(event) => setEmail(event.target.value)} />
        </div>
        <label htmlFor="auth-password">Password</label>
        <div className="sr-field">
          <input id="auth-password" type={visible ? 'text' : 'password'} autoComplete={registering ? 'new-password' : 'current-password'}
            aria-describedby={registering ? 'sr-password-guide' : undefined} placeholder={registering ? 'Create a password' : 'Enter your password'}
            minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} />
          <button type="button" aria-label={visible ? 'Hide password' : 'Show password'} aria-controls="auth-password"
            onClick={() => setVisible(!visible)}><AuthIcon name={visible ? 'hidden' : 'eye'} size={20} /></button>
        </div>
        {registering && <>
          <small id="sr-password-guide">Use 8 to 128 characters. {password.length > 0 && password.length < 8 && (8-password.length)+' more required.'}</small>
          <label htmlFor="confirm-password">Confirm password</label>
          <div className="sr-field">
            <input type={showConfirm ? 'text' : 'password'} id="confirm-password" required autoComplete="new-password"
              placeholder="Repeat your password" value={confirmation} onChange={e => confirm(e.target.value)}
              ref={node => { node?.setCustomValidity(confirmation && confirmation !== password ? 'Passwords must match.' : '') }}/>
            <button type="button" aria-label={showConfirm ? 'Hide confirmation' : 'Show confirmation'} onClick={() => toggle(!showConfirm)}><AuthIcon name={showConfirm ? 'hidden' : 'eye'} size={20}/></button>
          </div>
          {confirmation && confirmation !== password && <small role="status">Passwords must match.</small>}
        </>}
        <button className="auth-submit" type="submit" disabled={busy}>
          {busy ? 'Please wait…' : registering ? 'Create account' : 'Sign in'}
        </button>
        <div className="sr-switch-line">
          {registering ? 'Already have an account?' : "Don't have an account?"}{' '}
          <button className="auth-switch" type="button" disabled={busy} onClick={switchMode}>
            {registering ? 'Sign in' : 'Create an account'}
          </button>
        </div>
      </form>
    </AuthExperience>
  )
}

const pageHeadings = {
  insights: ['Business Insights', 'Review requests and frequently flagged questions. Callback totals exclude human handoffs.'],
  dashboard: ['Business settings', 'Manage your business name, account and appearance.'],
  preview: ['Chat preview', 'Test your assistant privately with saved answers and your customer catalogue.'],
  knowledge: ['Knowledge Base', 'Give your AI assistant the information it needs to answer customers accurately.'],
  knowledgeGaps: ['Knowledge Gaps', 'Review flagged questions and mark them resolved after adding an answer.'],
  catalogue: ['Catalogue', 'Manage the products and services your assistant can recommend to customers.'],
  widget: ['Embed Widget', 'Choose what visitors can ask and install the widget on your site.'],
  leads: ['Leads', 'Manage customer enquiries and callback requests.'],
  conversation: ['Visitor conversation', 'Reply to a visitor’s request for help.'],
  appointments: ['Appointment requests', 'Confirm scheduled requests to reserve a slot. Other confirmations only record your decision.'],
}

async function addSource(csrfToken, title, content) {
  const response = await fetch('/api/knowledge-sources', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({ title, content }),
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`)
  return payload.source
}

function matchesPublication(source) {
  return source.content === source.publishedContent && (!source.fromReply || source.title === source.publishedQuestion)
}

function KnowledgeBasePage({ csrfToken, recordId, savedFaqs, editor, resetFaqs, go, unavailable }) {
  const [panel, setPanel] = useState(['faq','text','pdf'].includes(recordId) ? recordId : '')
  const [expanded, expand] = useState(Boolean(recordId && !panel))
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('All')
  const [sort, setSort] = useState('Recent')
  const [publication, setPublication] = useState(null)
  const published = publication?.faqs === savedFaqs ? publication.indexes : null
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/widget', { signal: controller.signal })
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (!controller.signal.aborted) setPublication({ faqs: savedFaqs, indexes: data?.widget?.selectedFaqIndexes }) })
      .catch(() => { if (!controller.signal.aborted) setPublication(null) })
    return () => controller.abort()
  }, [savedFaqs])

  function reveal() {
    setPanel('')
    expand(true)
    setSearch('')
    setFilter('All')
    setSort('Recent')
  }
  function cancel() {
    setPanel('')
    setTitle('')
    setContent('')
    setPdfFile(null)
    setScanAll(false)
    setPdfError('')
    setError('')
  }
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
      const source = await addSource(csrfToken, title, content)
      setSources(current => [source, ...current])
      reveal()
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
      reveal()
      setPdfResult({ id: payload.source.id, ...payload.extraction })
    } catch (uploadError) {
      setPdfError(`Could not process PDF: ${uploadError.message}`)
    } finally {
      setUpdatingId('')
    }
  }


  const entries = [
    ...savedFaqs.map((faq,i) => ({ title: faq.question, content: faq.answer, faq: true, published: published?.includes(i) })),
    ...sources,
  ]
  const visible = entries.filter(item => {
    if (filter === 'FAQs' && !item.faq || filter === 'Text & PDFs' && item.faq) return false
    if (filter === 'Published' && !item.published) return false
    if (filter === 'Drafts' && item.published !== false && (item.faq || matchesPublication(item))) return false
    return (item.title+' '+item.content).toLowerCase().includes(search.trim().toLowerCase())
  })
  if (sort === 'Title') visible.sort((a,b) => a.title.localeCompare(b.title))
  return <section id="knowledge-base">
    <div className="tiles">
      <Tile icon="gaps" title="Add FAQs" action="Manage FAQs" disabled={unavailable} onClick={() => setPanel('faq')}>Add common customer questions and answers.</Tile>
      <Tile icon="knowledge" title="Add information" action="Write a source" onClick={() => setPanel('text')}>Share business details, policies and instructions.</Tile>
      <Tile icon="plus" title="Add PDF" action="Upload a PDF" onClick={() => setPanel('pdf')}>Extract text from documents, catalogues and guides.</Tile>
    </div>
    {panel === 'faq' && !unavailable && editor(saved => {
      if (saved) { reveal(); setMessage('FAQs saved. Check publication in Embed Widget.') }
      else { resetFaqs(); setPanel('') }
    })}
    {panel === 'text' && <Drawer title="Add information" busy={isSaving} onClose={cancel}>
      {error && <div className="api-alert" role="alert">{error}</div>}
      <form className="knowledge-form" onSubmit={saveSource}>
        <label className="field-label" htmlFor="source-title">Source title</label>
        <input id="source-title" value={title} onChange={(event) => { setTitle(event.target.value); setMessage(''); setError('') }} maxLength={120} placeholder="e.g. Services and prices" required disabled={isSaving} />
        <label className="field-label" htmlFor="source-content">Plain-text information</label>
        <p className="widget-note">You can paste several Q&amp;As here. Start each question with “Q:” and each answer on the next line with “A:”.</p>
        <textarea id="source-content" value={content} onChange={(event) => { setContent(event.target.value); setMessage(''); setError('') }} maxLength={20000} rows={7} placeholder="Add details customers may ask about…" required disabled={isSaving} />
        <div className="knowledge-form-footer"><span>{content.length.toLocaleString()} / 20,000 characters</span><button className="save-button" type="submit" disabled={isSaving || !title.trim() || !content.trim()}>{isSaving ? 'Saving…' : 'Save source'} <span>→</span></button></div>
        <button type="button" onClick={cancel} disabled={isSaving}>Cancel</button>
      </form>
    </Drawer>}
    {panel === 'pdf' && <Drawer title="Add PDF" busy={!!updatingId} onClose={cancel}>
      <form className="knowledge-form pdf-upload-form" onSubmit={uploadPdf}>
        <label className="drop" onDragOver={e => e.preventDefault()} onDrop={e => {
          e.preventDefault()
          if (!updatingId) { setPdfFile(e.dataTransfer.files[0] || null); setPdfError('') }
        }}><span className="file-art" aria-hidden="true"><Icon name="knowledge"/></span>Drop a PDF here or browse
        <input id="source-pdf" type="file" accept=".pdf,application/pdf" onChange={(event) => { setPdfFile(event.target.files?.[0] || null); setPdfError(''); setError(''); setMessage('') }} disabled={Boolean(updatingId || isLoading || deletingId)} />
        </label>
        <p className="widget-note">Up to 10 MB, 50 pages and 20,000 characters. We use English OCR on pages without selectable text and discard the PDF after reading it.</p>
        <label className="widget-toggle">
          <input type="checkbox" checked={scanAll} onChange={event => setScanAll(event.target.checked)} disabled={Boolean(updatingId)} />
          <span><strong>Use OCR on every page</strong><small>Try this when an upload or replacement misses text inside images. Scanning can take up to 90 seconds.</small></span>
        </label>
        {pdfError && <div ref={pdfErrorRef} className="api-alert" role="alert">{pdfError}</div>}
        <div className="knowledge-form-footer"><span>{pdfFile ? `${pdfFile.name} · ${(pdfFile.size / (1024 * 1024)).toFixed(1)} MB` : 'PDF sources stay private drafts'}</span><button className="save-button" type="submit" disabled={!pdfFile || Boolean(updatingId || isLoading || deletingId)}>{updatingId === 'new-pdf-source' ? 'Extracting…' : 'Upload PDF'} <span>→</span></button></div>
      </form>
    </Drawer>}
    {!panel && <>
      {error && <div className="api-alert" role="alert">{error}</div>}
      {message && <p className="knowledge-message" role="status">{message}</p>}
        {pdfError && <div ref={pdfErrorRef} className="api-alert" role="alert">{pdfError}</div>}
    </>}
    <section className="panel library">
      <button type="button" className="reveal" aria-expanded={expanded} onClick={() => expand(!expanded)}>
        <Icon name="knowledge"/>View your sources <span>{isLoading || unavailable ? '…' : entries.length}</span><Icon name="chevron"/>
      </button>
      {expanded && <div className="records">
        <div className="filters">
          <input type="search" placeholder="Search sources" aria-label="Search sources" value={search} onChange={e => setSearch(e.target.value)}/>
          <select aria-label="Filter sources" value={filter} onChange={e => setFilter(e.target.value)}>
            {['All','FAQs','Text & PDFs','Published','Drafts'].map(option => <option key={option}>{option}</option>)}
          </select>
          <select aria-label="Source order" value={sort} onChange={e => setSort(e.target.value)}><option value="Recent">FAQs first</option><option value="Title">Title A–Z</option></select>
        </div>
        <p className="widget-note">FAQs are published in Embed Widget. PDF extracts and text are stored together.</p>
        {sources.length > 0 && <label className="widget-toggle"><input type="checkbox" checked={scanAll} onChange={e => setScanAll(e.target.checked)} disabled={!!updatingId}/>Use OCR on every page for PDF replacement</label>}
        {isLoading ? <Loading label="Loading sources"/> : !visible.length ? <p className="knowledge-empty">No sources to show.</p> :
          visible.map((source,index) => source.faq ?
          <article key={'faq-'+index} className="knowledge-source">
            <div className="knowledge-source-heading"><div><Icon name="gaps"/><h4>{source.title}</h4><span className="widget-note">FAQ</span></div>
              <span className="status" data-status={source.published ? 'Published' : 'Private'}>{source.published === undefined ? 'Check widget settings' : source.published ? 'Published' : 'Private'}</span></div>
            <details className="knowledge-preview"><summary>Preview answer</summary><p>{source.content}</p></details>
            <div className="knowledge-source-actions"><button onClick={() => setPanel('faq')}>Edit FAQs</button>
              <button onClick={() => go('widget')}>Manage publication</button></div>
          </article> : (
          <article className="knowledge-source" id={`source-${source.id}`} tabIndex={-1} key={source.id}>
            <div className="knowledge-source-heading"><div><Icon name="knowledge"/>{source.fromReply && <span className="widget-note">Visitor Q&amp;A</span>}<h4>{source.title}</h4><time>{new Date(source.createdAt).toLocaleDateString()}</time><p className="status" data-status={source.published ? 'Published' : 'Private'}>{source.published ? (matchesPublication(source) ? 'Published' : 'Published · draft edits are not live') : 'Private'}</p></div><button className="source-delete" type="button" onClick={() => deleteSource(source.id)} disabled={Boolean(deletingId || updatingId)}>{deletingId === source.id ? 'Deleting…' : 'Delete'}</button></div>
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
      </div>}
    </section>
    <button className="auth-switch" onClick={() => go('knowledgeGaps')}>Review knowledge gaps →</button>
  </section>
}

function EmbedWidgetPage({ csrfToken }) {
  const [loaded, setLoaded] = useState(false)
  const [showPreview, setShowPreview] = useState(false)
  const [widgetId, setWidgetId] = useState('')
  const version = useRef(null)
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
        version.current = widgetResponse.headers.get(versionHeader)
        if (shopResponse.headers.get(versionHeader) !== version.current) throw new Error('FAQs changed. Refresh before choosing which to publish.')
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
        setLoaded(true)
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
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken, [versionHeader]: version.current },
        body: JSON.stringify({ enabled, faqIndexes: selectedFaqIndexes, callbackRequestsEnabled, appointmentRequestsEnabled, timezone: shopTimezone, availabilityEnabled, availabilityStaffName, availabilityServiceName, weeklyWorkingHours }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`)
      version.current = response.headers.get(versionHeader)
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
      {isLoading ? <Loading label="Loading widget settings"/> : loaded && <>
        <form className="widget-settings-form" onSubmit={saveSettings}>
          <label className="widget-toggle"><input type="checkbox" checked={enabled} onChange={(event) => { setEnabled(event.target.checked); setMessage(''); setError('') }} disabled={isSaving} /><span><strong>Enable public widget</strong><small>Visitors can see published FAQs and approved Knowledge Base answers.</small></span></label>
          <h3>Customer permissions</h3>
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
          <h3>Appointment requests</h3>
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
            <h3>Working hours</h3>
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
            {savedFaqs.length === 0 && <p className="knowledge-empty">Save at least one complete FAQ in Knowledge Base before publishing.</p>}
            {savedFaqs.map((faq, index) => <label className="widget-faq-choice" key={`${index}-${faq.question}`}><input type="checkbox" checked={selectedFaqIndexes.includes(index)} onChange={() => toggleFaq(index)} disabled={isSaving} /><span><strong>{faq.question}</strong><small>{faq.answer}</small></span></label>)}
          </div>
          <div className="form-footer"><span className="save-feedback visible">{enabled ? 'Public widget' : 'Widget disabled'}</span><button className="save-button" type="submit" disabled={isSaving}>{isSaving ? 'Saving…' : 'Save widget settings'} <span>→</span></button></div>
        </form>
        <div className="widget-snippet-section">
          <div className="row"><h2>Website installation</h2>
            <button type="button" aria-expanded={showPreview} onClick={() => setShowPreview(!showPreview)}>Preview saved widget</button>
          </div>
          {showPreview && <Drawer title="Saved widget" onClose={()=>setShowPreview(false)}>
            <p className="widget-note">This is your public widget. Submitted requests reach your shop.</p>
            <iframe className="embed-sample" title="Preview saved widget" src={embedUrl} referrerPolicy="no-referrer"/>
            <a target="_blank" rel="noreferrer" href={embedUrl}>Open in a new tab ↗</a>
          </Drawer>}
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

  return <CustomerBoard records={leads} loading={loading} error={error} recordId={recordId}>
    {lead => <article className="lead-card">
      <div className="lead-heading"><h3>{lead.name}</h3><span className="status" data-status={lead.status}>{lead.status}</span></div>
      {lead.type === 'human_handoff' && <><span className="lead-handoff-label">Needs human help</span><p className="lead-question">{lead.question}</p></>}
      {lead.type === 'human_handoff' && lead.conversationId && <button className="lead-conversation-link" type="button" onClick={() => onOpenConversation(lead.conversationId)}>Open conversation</button>}
      <a href={`tel:${lead.phone}`}>{lead.phone}</a>
      {lead.message && <p>{lead.message}</p>}
      <time dateTime={lead.createdAt}>Requested {new Date(lead.createdAt).toLocaleString()}</time>
      {lead.status !== 'Closed' && <button className="lead-next-action" type="button" disabled={savingLeadId === lead.id} onClick={() => advanceLead(lead)}>{savingLeadId === lead.id ? 'Saving…' : lead.status === 'New' ? 'Mark contacted' : 'Close lead'}</button>}
      {statusErrors[lead.id] && <p className="api-alert" role="alert">Could not update status: {statusErrors[lead.id]}</p>}
      {lead.type === 'callback' && <LeadReview leadId={lead.id} csrfToken={csrfToken} />}
    </article>}
  </CustomerBoard>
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
  return <CustomerBoard appointments records={requests} loading={loading} error={error} recordId={recordId}>
    {item => <article className="lead-card">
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
    </article>}
  </CustomerBoard>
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
  const [activity, setActivity] = useState(null)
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
  const [publicPage, setPublicPage] = useState(() => location.hash.slice(1))
  const [onboarding, setOnboarding] = useState(false)
  const [{ activePage, recordId, revision }, navigate] = useState(() => ({ activePage: pageFor(location.hash.slice(1)) }))
  function setActivePage(page, target) {
    const hash = '#' + routes[page]
    if (location.hash !== hash) history.pushState(null, '', hash)
    navigate(previous => ({ activePage: page, recordId: target, revision: (previous.revision || 0) + 1 }))
    window.scrollTo(0, 0)
  }
  useEffect(() => {
    function sync() {
      const hash = location.hash.slice(1)
      if (user) {
        const editor = document.querySelector('.faq-editor')
        if (editor && (editor.getAttribute('aria-busy') === 'true' ||
            (editor.dataset.dirty === 'true' && !window.confirm('Discard unsaved FAQ changes?')))) {
          history.pushState(null, '', '#knowledge-base')
          return
        }
        navigate({ activePage: pageFor(hash) })
        window.scrollTo(0,0)
      } else {
        setPublicPage(hash)
        if (csrfToken) setAuthError('')
        if (['home','login','register'].includes(hash)) window.scrollTo(0,0)
      }
    }
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [user, csrfToken])
  const [activeConversationId, setActiveConversationId] = useState('')
  const [draftName, setDraftName] = useState('')
  const [faqLimit, setFaqLimit] = useState(Infinity)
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

  const hasUnsavedChanges = (draftName.trim() || 'Your shop') !== savedName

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
        setFaqLimit(Number(response.headers.get('X-ShopReply-FAQ-Limit')) || Infinity)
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
      setOnboarding(mode === 'register')
      setActivePage(pageFor(publicPage))
      setActiveConversationId('')
      setAuthError('')
      setLoadError('')
      setSaveError('')
      setSaveMessage('')
      setDraftName('')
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
    setActivity(null)
    setUser(null)
    setOnboarding(false)
    history.replaceState(null, '', location.pathname)
    setPublicPage('')
    navigate({ activePage: 'insights' })
    window.scrollTo(0, 0)
    setActiveConversationId('')
    setAuthError('')
    setDraftName('')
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

  async function saveSettings(event, field = 'name', draftFaqs) {
    event.preventDefault()
    setIsSaving(true)
    setSaveMessage('')
    setSaveError('')

    try {
      // The shop endpoint replaces both fields. Keep the other field from the latest server record.
      const latest = await fetch('/api/shop')
      if (!latest.ok) throw new Error('Could not check the current shop. Please try again.')
      const { shop: current } = await latest.json()
      const editingFaqs = field === 'faqs'
      if (editingFaqs ? JSON.stringify(normalizeFaqs(current.faqs)) !== JSON.stringify(savedFaqs) : current.shopName !== savedName) {
        throw new Error('These details changed in another tab. Refresh before saving.')
      }
      const response = await fetch('/api/shop', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken, [versionHeader]: latest.headers.get(versionHeader) },
        body: JSON.stringify({ shopName: editingFaqs ? current.shopName : draftName, faqs: editingFaqs ? draftFaqs : current.faqs }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`)

      const shop = payload.shop
      const faqs = normalizeFaqs(shop.faqs)
      setLoadError('')
      setSavedName(shop.shopName)
      setSavedFaqs(faqs)
      if (!editingFaqs || draftName === savedName) setDraftName(shop.shopName)
      setSaveMessage(editingFaqs ? 'FAQs saved' : 'Your changes are saved')
      return true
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
      if (payload.handoffOffered === true) {
        setHandoff({ question: submitted, language, idempotencyKey: crypto.randomUUID(), status: 'offered' })
      }
      if (useAgentPreview && typeof payload.knowledgeGapOffer === 'string') {
        setKnowledgeGap({ question: submitted, token: payload.knowledgeGapOffer, status: 'offered' })
      }
      if (payload.appointmentOffer) {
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

  if (!authChecked) return <main className="boot" role="status">ShopReply</main>
  if (!user) {
    if (['register','login'].includes(publicPage) || (Object.values(routes).includes(publicPage) && publicPage !== 'top')) {
      return <SignIn mode={publicPage === 'register' ? 'register' : 'login'} busy={authBusy} error={authError} onSubmit={authenticate} />
    }
    return <Suspense fallback={<main className="boot" role="status">ShopReply</main>}><Landing/></Suspense>
  }
  const shop = <>
    <div className="section-heading shop-identity"><span className="monogram">{(draftName.trim()[0] || '?').toUpperCase()}</span>
      <h2>{draftName.trim() || 'Your shop'}</h2></div>
    <label className="field-label" htmlFor="shop-name">Shop name</label>
    <div className="shop-name-field">
      <span className="shop-name-icon"><Icon name="shop" size={17} /></span>
      <input id="shop-name" value={draftName} onChange={(event) => { setDraftName(event.target.value); setSaveMessage(''); setSaveError('') }} placeholder="Your business name" required disabled={isLoading || isSaving || !!loadError} />
    </div>
  </>
  function openRecord({ kind, id }) {
    if (kind === 'conversation') {
      setActiveConversationId(id)
      setActivePage('conversation')
    } else setActivePage(kind === 'appointment' ? 'appointments' : 'leads', id)
  }
  function finishSetup() {
    setDraftName(savedName)
    setOnboarding(false)
    setActivePage('insights')
    setSaveError('')
    setSaveMessage('')
  }
  if (onboarding) return <Onboarding shop={shop} busy={isLoading || isSaving} error={loadError || saveError || authError}
    onSave={saveSettings} onAdd={(title,content) => addSource(csrfToken,title,content)} onDone={finishSetup} signOut={signOut}/>


  const [pageTitle, pageSubtitle] = pageHeadings[activePage]
  const reviewInProgress = Boolean(appointmentOffer) || handoffOpen || gapReviewOpen

  return (
    <div className="app-shell">
      <OwnerNavbar name={savedName} csrfToken={csrfToken} email={user.email} activePage={activePage} go={setActivePage} signOut={signOut}
        onOpen={openRecord} onActivity={setActivity} />
      <main className="main-content" id="top">
        <div className="page-content" data-page={activePage} key={activePage}>
          <section className="page-heading">
            {['insights','widget','dashboard'].includes(activePage) && <Sculpture className="page-art"/>}
            <div>
              <h1 tabIndex={-1}>{activePage === 'insights' ? 'Welcome back' + (savedName ? ', ' + savedName : '') : pageTitle}</h1>
              <p className="page-subtitle">{activePage === 'insights' ? 'All-time overview of your customer requests.' : pageSubtitle}</p>
            </div>
            {activePage === 'insights' && <button className="save-button" onClick={() => setActivePage('knowledge','faq')}><Icon name="plus"/>Add FAQ</button>}
            {activePage === 'dashboard' && <div className="form-footer">
              <span className={`save-feedback ${saveMessage && saveMessage !== 'FAQs saved' ? 'visible' : ''}`} aria-live="polite"><Icon name="check" size={15} />{saveMessage}</span>
              <button className="save-button" type="submit" form="shop-details" disabled={isLoading || isSaving || !!loadError}>{isSaving ? 'Saving…' : 'Save changes'} <span>→</span></button>
            </div>}
          </section>

          {authError && <div className="api-alert" role="alert">{authError}</div>}

          {loadError && <div className="api-alert" role="alert">{loadError}</div>}
          {activePage === 'dashboard' && saveError && <div className="api-alert" role="alert">{saveError}</div>}
          {['dashboard','knowledge'].includes(activePage) && !isLoading && !loadError && <ShopWarnings savedFaqs={savedFaqs}/>}
          {activePage === 'insights' ? <InsightsPage go={setActivePage} activity={activity} onOpen={openRecord}/>
          : activePage === 'knowledgeGaps' ? <KnowledgeGapsPage csrfToken={csrfToken}/>
          : activePage === 'catalogue' ? <CataloguePage create={recordId === 'new'} csrfToken={csrfToken}/>
          : activePage === 'knowledge' ? <KnowledgeBasePage key={recordId} recordId={recordId} csrfToken={csrfToken}
              savedFaqs={savedFaqs} go={setActivePage} unavailable={isLoading || !!loadError}
              editor={close => <FaqEditor savedFaqs={savedFaqs} limit={faqLimit} isSaving={isSaving} saveError={saveError}
                clearError={() => setSaveError('')} saveSettings={saveSettings} close={close}/>}
              resetFaqs={() => setSaveError('')}/>
          : activePage === 'widget' ? <EmbedWidgetPage csrfToken={csrfToken}/>
          : activePage === 'leads' ? <LeadsPage key={revision} recordId={recordId} csrfToken={csrfToken} onOpenConversation={(id) => { setActiveConversationId(id); setActivePage('conversation') }}/>
          : activePage === 'conversation' ? <OwnerConversationPage onReview={id => setActivePage('knowledge', id)} key={activeConversationId} conversationId={activeConversationId} csrfToken={csrfToken} onBack={() => setActivePage('leads')}/>
          : activePage === 'appointments' ? <AppointmentRequestsPage key={revision} recordId={recordId} csrfToken={csrfToken}/>
          : activePage === 'dashboard' ? (
            <div className="settings">
              <form className="setup-panel" id="shop-details" onSubmit={saveSettings}>
                {shop}
                {hasUnsavedChanges && <p className="widget-note">Unsaved changes</p>}
                <button type="button" onClick={() => setActivePage('knowledge')}>Manage FAQs <Icon name="chevron"/></button>
              </form>
              <section className="panel"><h2>Owner account</h2><p>{user.email}</p><h3>Appearance</h3><ThemePicker/></section>
            </div>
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
                  <div className="bot-avatar"><Logo/></div>
                  <div className="bot-name"><strong>{savedName || 'Your shop'}</strong><span><i /> We’re here to help</span></div>
                  {messages.length > 1 && <button className="new-chat" type="button" disabled={isTyping || reviewInProgress} onClick={startPreviewChat}>New chat</button>}
                </div>
                <ChatMessages className="chat-messages" messages={messages} pending={isTyping}>
                  {messages.map((message, index) => (
                    <div className={`message-row ${message.role}`} key={`${index}-${message.role}`}>
                      {message.role === 'assistant' && <span className="message-avatar"><Logo/></span>}
                      {message.catalogue ? <CatalogueResults catalogue={message.catalogue} /> : <div className="message-bubble" lang={message.language}>{message.text}</div>}
                    </div>
                  ))}
                  {isTyping && <div className="message-row assistant"><span className="message-avatar"><Logo/></span><div className="message-bubble typing"><i /><i /><i /></div></div>}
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

          <footer className="page-footer"><span>© {copyrightYear} ShopReply</span></footer>
        </div>
      </main>
    </div>
  )
}

export default App
