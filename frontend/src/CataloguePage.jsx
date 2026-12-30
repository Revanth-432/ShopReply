import { ownerFetch as fetch } from './ownerFetch.js'
import { useEffect, useState } from 'react'

import { Drawer, Loading, Tile } from './Interface.jsx'
import { catalogueView } from './board.js'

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

export default function CataloguePage({ csrfToken, create }) {
  const [show, setShow] = useState(create)
  const [search, setSearch] = useState('')
  const [visibility, filter] = useState('')
  const [sort, setSort] = useState('')
  const [type, setType] = useState('')
  function display(value) {
    setType(value)
    setSearch('')
    filter('')
  }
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
    setShow(false)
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
    if (saved) {
      display('')
      resetDraft()
    }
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
    setShow(true)
  }

  const visible = catalogueView(items,type,visibility,search,sort)
  return (
    <section className="catalogue-panel" aria-label="Catalogue">
      <div className="tiles">
        <Tile icon="plus" title="Add item" action="Create item" disabled={busy || loading} onClick={() => { setError(''); setShow(true) }}>Add product or service.</Tile>
        {['product','service'].map(kind => {
          const list = items.filter(item => item.type === kind)
          const name = kind === 'product' ? 'Products' : 'Services'
          return <Tile icon={kind === 'product' ? 'catalogue' : 'shop'} title={name}
            key={kind} aria-pressed={type === kind} action={'View '+name.toLowerCase()} onClick={() => display(kind)}>
            {loading ? 'Loading…' : list.length+' total · '+list.filter(item => item.customerVisible).length+' in customer chat'}
          </Tile>
        })}
      </div>
      {show && <Drawer title={editingId ? 'Edit catalogue item' : 'Add catalogue item'} onClose={resetDraft} busy={busy}>
      <p>Drafts are hidden. Private agent only is for owner previews. Customer chat makes items public. Changes to visible items go live when saved.</p>
      {error && <div className="api-alert" role="alert">{error}</div>}
      <form className="knowledge-form catalogue-form" onSubmit={submit}>
        <label>Name<input id="catalogue-name" required maxLength={120} value={draft.name} onChange={(event) => change('name', event.target.value)} disabled={busy} /></label>
        <label>Type<select value={draft.type} onChange={(event) => change('type', event.target.value)} disabled={busy}><option value="product">Product</option><option value="service">Service</option></select></label>
        <label>Short description<textarea required rows={3} maxLength={300} value={draft.description} onChange={(event) => change('description', event.target.value)} disabled={busy} /></label>
        <label>Price (INR)<input required inputMode="decimal" type="number" min="0" max="10000000" step="0.01" value={draft.price} onChange={(event) => change('price', event.target.value)} disabled={busy} /></label>
        <div className="knowledge-source-actions">
          {!editingId && <label className="catalogue-publish"><input type="checkbox" checked={draft.customerVisible} disabled={busy} onChange={event => change('customerVisible', event.target.checked)} /> Show in customer chat</label>}
          <button className="save-button" type="submit" disabled={loading || busy}>{editingId ? 'Save changes' : 'Add item'}</button>
          <button className="lead-conversation-link" type="button" onClick={resetDraft} disabled={busy}>Cancel</button>
        </div>
      </form>

      </Drawer>}
      {!show && error && <div className="api-alert" role="alert">{error}</div>}
      <section className="panel">
        <div className="row"><h2>{type ? type === 'service' ? 'Services' : 'Products' : 'All items'} · {visible.length}</h2>
          {type && <button onClick={() => display('')}>View all</button>}</div>
        <div className="filters">
          <input type="search" placeholder="Search catalogue" aria-label="Search catalogue" value={search} onChange={e => setSearch(e.target.value)}/>
          <select aria-label="Visibility filter" value={visibility} onChange={e => filter(e.target.value)}>
            <option value="">All visibility</option><option value="draft">Draft</option><option value="agent">Private agent only</option><option value="customers">Customer chat</option>
          </select>
          <select aria-label="Price order" value={sort} onChange={e => setSort(e.target.value)}>
            <option value="">Default order</option><option value="1">Lowest price</option><option value="-1">Highest price</option>
          </select>
        </div>
        <p className="widget-note">Drafts are hidden. Private agent only is for your preview. Customer chat makes an item public.</p>
      <p className="knowledge-empty" role="status">{notice}</p>
      {loading ? <Loading label="Loading catalogue"/> : visible.length === 0 ? <p className="knowledge-empty">No items to show.</p> : (
        <div className="leads-list">{visible.map((item) => (
          <article className="knowledge-source" key={item.id}>
            <div className="knowledge-source-heading"><div><h4>{item.name}</h4><p className="widget-note">{item.type === 'service' ? 'Service' : 'Product'} · <strong className="item-price">{formatPrice(item.pricePaise)}</strong></p></div><span className="status" data-status={item.published ? 'Published' : 'Unpublished'}>{item.customerVisible ? 'Customer chat' : item.published ? 'Agent only' : 'Draft'}</span></div>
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
    </section>
  )
}
