import { useEffect, useRef, useState } from 'react'
import { Drawer, Icon } from './Interface.jsx'
import { faqErrors, faqPayload } from './faqRows.js'
import './FaqEditor.css'

function blank(id) {
  return { id, question: '', answer: '', previousIndex: null, open: true }
}

export default function FaqEditor({ savedFaqs, limit, isSaving, saveError, clearError, saveSettings, close }) {
  const nextId = useRef(savedFaqs.length + 1)
  const submitting = useRef(false)
  const [rows, setRows] = useState(() => savedFaqs.length
    ? savedFaqs.map((faq, index) => ({ ...faq, id: index, previousIndex: index, open: savedFaqs.length <= 3 }))
    : [blank(0)])
  const [attempted, setAttempted] = useState(false)
  const [removing, setRemoving] = useState(false)
  const busy = isSaving || removing
  const errors = attempted ? faqErrors(rows) : []
  const payload = faqPayload(rows)
  const dirty = payload.length !== savedFaqs.length || payload.some((row, i) =>
    row.previousIndex !== i || row.question !== savedFaqs[i].question || row.answer !== savedFaqs[i].answer)

  useEffect(() => {
    if (!dirty) return
    const warn = event => { event.preventDefault(); event.returnValue = true }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  function cancel() {
    if (!busy && (!dirty || window.confirm('Discard unsaved FAQ changes?'))) close(false)
  }

  function focus(id, field = 'question') {
    requestAnimationFrame(() => {
      const input = document.getElementById(field + '-' + id)
      input?.focus({ preventScroll: true })
      input?.closest('article')?.scrollIntoView({
        block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
    })
  }

  function change(id, patch) {
    clearError()
    setRows(current => current.map(row => row.id === id ? { ...row, ...patch } : row))
  }

  function append() {
    const row = blank(nextId.current++)
    setRows(current => [...current, row])
    focus(row.id)
  }

  async function remove(row, card) {
    if (row.previousIndex !== null && !window.confirm('Remove this saved FAQ? It will be deleted when you save.')) return
    clearError()
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setRemoving(true)
      await card.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateX(8px)' }], { duration: 140 }).finished.catch(() => {})
      setRemoving(false)
    }
    if (rows.length === 1) {
      const fresh = blank(nextId.current++)
      setRows([fresh])
      focus(fresh.id)
    } else {
      const index = rows.indexOf(row)
      setRows(current => current.filter(r => r.id !== row.id))
      requestAnimationFrame(() => document.querySelectorAll('.faq-toggle')[Math.min(index, rows.length - 2)]?.focus())
    }
  }

  async function submit(event) {
    event.preventDefault()
    if (busy || submitting.current) return
    setAttempted(true)
    const problems = faqErrors(rows)
    const first = problems.findIndex(error => error.question || error.answer)
    if (first !== -1) {
      setRows(rows.map((row, i) => problems[i].question || problems[i].answer ? { ...row, open: true } : row))
      focus(rows[first].id, problems[first].question ? 'question' : 'answer')
      return
    }
    submitting.current = true
    try {
      if (await saveSettings(event, 'faqs', payload)) close(true)
    } finally { submitting.current = false }
  }

  return <Drawer title="Manage FAQs" busy={busy} onClose={cancel}>
    <form className="faq-editor" onSubmit={submit} aria-busy={isSaving} data-dirty={dirty}>
      <div className="faq-scroll">
        <p>Add frequently asked questions to help your AI assistant answer customers accurately.</p>
        {rows.map((row, index) => {
          const number = index + 1
          const issue = errors[index] || {}
          return <article key={row.id} className="faq-entry">
            <div className="faq-bar">
              <button type="button" className="faq-toggle" aria-expanded={row.open} aria-controls={'fields-'+row.id}
                onClick={() => change(row.id, { open: !row.open })}>
                <Icon name="chevron" size={16}/> FAQ {number}
                {!row.open && <span>{row.question.trim() || 'New question'}</span>}
              </button>
              <button type="button" className="faq-trash" disabled={busy} aria-label={'Delete FAQ '+number}
                title={'Delete FAQ '+number} onClick={event => remove(row, event.currentTarget.closest('article'))}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
                  strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 6h18M9 6V3h6v3M5 6l1 14q0 1 1 1h10q1 0 1-1l1-14M10 10v7m4-7v7"/>
                </svg>
              </button>
            </div>
            <div id={'fields-'+row.id} className="faq-fields" hidden={!row.open}>
              <label htmlFor={'question-'+row.id}>Question</label>
              <input id={'question-'+row.id} autoComplete="off" value={row.question} placeholder="Enter a customer question"
                disabled={busy} onChange={e => change(row.id, { question: e.target.value })}
                aria-invalid={!!issue.question} aria-describedby={issue.question ? 'question-error-'+row.id : undefined}/>
              {issue.question && <small id={'question-error-'+row.id} role="alert">{issue.question}</small>}
              <label htmlFor={'answer-'+row.id}>Answer</label>
              <textarea id={'answer-'+row.id} rows="3" value={row.answer} placeholder="Write your answer here..."
                disabled={busy} onChange={e => change(row.id, { answer: e.target.value })}
                aria-invalid={!!issue.answer} aria-describedby={issue.answer ? 'answer-error-'+row.id : undefined}/>
              {issue.answer && <small id={'answer-error-'+row.id} role="alert">{issue.answer}</small>}
              <small className="faq-counter">{row.answer.length.toLocaleString()} characters</small>
            </div>
          </article>
        })}
        {rows.length < limit
          ? <button type="button" className="faq-add" disabled={busy} onClick={append}><Icon name="plus"/>Add another FAQ</button>
          : <p role="status">The current safety limit is {limit} FAQs. Remove a row to add another.</p>}
      </div>
      <footer>
        {saveError && <div role="alert" className="api-alert">{saveError}</div>}
        <div className="row">
          <button type="button" disabled={busy} onClick={cancel}>Cancel</button>
          <button className="save-button" disabled={busy}>{isSaving ? 'Saving…' : 'Save FAQs'}</button>
        </div>
      </footer>
    </form>
  </Drawer>
}
