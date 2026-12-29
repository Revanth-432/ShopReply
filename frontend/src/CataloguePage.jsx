import { ownerFetch as fetch } from './ownerFetch.js'
import { useEffect, useState } from 'react'

const emptyItem = { name: '', type: 'product', description: '', price: '', customerVisible: false }

function formatPrice(pricePaise) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: pricePaise % 100 ? 2 : 0 }).format(pricePaise / 100)
}

async function catalogueRequest(path, options) {
  const response = await fetch(`/api/catalogue${path}`, options)
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(payload.error || 'Could not complete the catalogue request.')
  return payload
}

export default function CataloguePage({ csrfToken }) {
  const [items, setItems] = useState([])
  const [draft, setDraft] = useState(emptyItem)
  const [editingId, setEditingId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    catalogueRequest('', { signal: controller.signal })
      .then((payload) => { if (!controller.signal.aborted) setItems(payload.items) })
      .catch((loadError) => { if (!controller.signal.aborted) setError(loadError.message) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [])

  function change(field, value) {
    setDraft((current) => ({ ...current, [field]: value }))
  }

  function resetDraft() {
    setDraft(emptyItem)
    setEditingId(null)
  }

  async function save(path, method, body, success) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const { item } = await catalogueRequest(path, {
        method, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: JSON.stringify(body),
      })
      setItems((current) => current.some(({ id }) => id === item.id)
        ? current.map((previous) => previous.id === item.id ? item : previous)
        : [...current, item])
      setNotice(success)
      return true
    } catch (saveError) {
      setError(saveError.message)
      return false
    } finally {
      setBusy(false)
    }
  }

  async function submit(event) {
    event.preventDefault()
    if (loading || busy) return
    const saved = await save(editingId ? `/${editingId}` : '', editingId ? 'PATCH' : 'POST', draft, editingId ? 'Item updated.' : draft.customerVisible ? 'Item added to customer chat.' : 'Item saved as a draft.')
    if (saved) resetDraft()
  }

  async function remove(item) {
    if (busy || !window.confirm('Delete ' + item.name + ' from this catalogue? This cannot be undone.')) return
    setBusy(true)
    setNotice('')
    setError('')
    try {
      await catalogueRequest('/' + item.id, { method: 'DELETE', headers: { 'X-CSRF-Token': csrfToken } })
      if (editingId === item.id) resetDraft()
      setItems(current => current.filter(row => row.id !== item.id))
      setNotice('Item deleted.')
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  function edit({ id, name, type, description, pricePaise }) {
    setEditingId(id)
    setDraft({ name, type, description, price: String(pricePaise / 100) })
    setNotice('')
    setError('')
    document.getElementById('catalogue-name')?.focus()
  }

  return (
    <section className="setup-panel catalogue-panel" aria-labelledby="catalogue-title">
      <div className="section-heading"><div><h2 id="catalogue-title">{editingId ? 'Edit catalogue item' : 'Add catalogue item'}</h2><p>Drafts are hidden. Private agent only makes an item available in the opt-in preview. Customer chat also shows it to visitors. Changes to visible items go live when you save.</p></div></div>
      {error && <div className="api-alert" role="alert">{error}</div>}
      <form className="knowledge-form catalogue-form" onSubmit={submit}>
        <label>Name<input id="catalogue-name" required maxLength={120} value={draft.name} onChange={(event) => change('name', event.target.value)} disabled={busy} /></label>
        <label>Type<select value={draft.type} onChange={(event) => change('type', event.target.value)} disabled={busy}><option value="product">Product</option><option value="service">Service</option></select></label>
        <label>Short description<textarea required rows={3} maxLength={300} value={draft.description} onChange={(event) => change('description', event.target.value)} disabled={busy} /></label>
        <label>Price (INR)<input required inputMode="decimal" type="number" min="0" max="10000000" step="0.01" value={draft.price} onChange={(event) => change('price', event.target.value)} disabled={busy} /></label>
        <div className="knowledge-source-actions">
          {!editingId && <label className="catalogue-publish"><input type="checkbox" checked={draft.customerVisible} disabled={busy} onChange={event => change('customerVisible', event.target.checked)} /> Show in customer chat</label>}
          <button className="save-button" type="submit" disabled={loading || busy}>{editingId ? 'Save changes' : 'Add item'}</button>
          {editingId && <button className="lead-conversation-link" type="button" onClick={resetDraft} disabled={busy}>Cancel edit</button>}
        </div>
      </form>
      <p className="knowledge-empty" role="status">{notice}</p>
      {loading ? <p className="knowledge-empty">Loading catalogue…</p> : items.length === 0 ? <p className="knowledge-empty">No catalogue items yet.</p> : (
        <div className="leads-list">{items.map((item) => (
          <article className="knowledge-source" key={item.id}>
            <div className="knowledge-source-heading"><div><h4>{item.name}</h4><p className="widget-note">{item.type === 'service' ? 'Service' : 'Product'} · {formatPrice(item.pricePaise)}</p></div><span className="status" data-status={item.published ? 'Published' : 'Unpublished'}>{item.customerVisible ? 'Customer chat' : item.published ? 'Agent only' : 'Draft'}</span></div>
            <p>{item.description}</p>
            <div className="knowledge-source-actions">
              <button className="lead-conversation-link" type="button" onClick={() => edit(item)} disabled={busy}>Edit</button>
              <button className="lead-conversation-link" type="button" onClick={() => remove(item)} disabled={busy}>Delete</button>
              <label className="item-visibility">Visibility
                <select aria-label={'Visibility for ' + item.name} disabled={busy}
                  value={item.customerVisible ? 'customers' : item.published ? 'agent' : 'draft'}
                  onChange={event => {
                    const visibility = event.target.value
                    save('/' + item.id + '/publication', 'PATCH', {
                      published: visibility !== 'draft', customerVisible: visibility === 'customers',
                    }, visibility === 'customers' ? 'Visible in customer chat.' : 'Hidden from customers.')
                  }}>
                  <option value="draft">Draft</option>
                  <option value="agent">Private agent only</option>
                  <option value="customers">Customer chat</option>
                </select>
              </label>
            </div>
          </article>
        ))}</div>
      )}
    </section>
  )
}
