import { useState } from 'react'
import './demo.css'

export default function DemoStorefront() {
  const initialIds = new URLSearchParams(window.location.search).get('widgets') || ''
  const [widgetIds, setWidgetIds] = useState(initialIds)
  const [activeIds, setActiveIds] = useState(initialIds.split(',').map((id) => id.trim()).filter(Boolean))
  const [error, setError] = useState('')

  function loadWidgets(event) {
    event.preventDefault()
    const nextIds = widgetIds.split(',').map((id) => id.trim()).filter(Boolean)
    if (nextIds.length === 0 || nextIds.length > 2 || nextIds.some((id) => !/^[a-f0-9]{32}$/i.test(id))) {
      setError('Enter one or two valid widget IDs (32 hexadecimal characters each).')
      return
    }
    setError('')
    setActiveIds(nextIds)
    const query = new URLSearchParams({ widgets: nextIds.join(',') })
    window.history.replaceState(null, '', `${window.location.pathname}?${query}`)
  }

  return (
    <main className="storefront">
      <header className="store-header"><a href="#home" className="store-brand">Northside Goods</a><nav aria-label="Store navigation"><a href="#home">Home</a><a href="#about">About</a><a href="#contact">Contact</a></nav></header>
      <section className="store-hero" id="home">
        <p className="eyebrow">A local ShopReply demo</p>
        <h1>Good service starts with a helpful answer.</h1>
        <p>Try the shop assistants below. Each one can answer only the FAQs its owner chose to publish.</p>
      </section>
      <section className="demo-controls" aria-labelledby="demo-title">
        <div><h2 id="demo-title">Preview your widgets</h2><p>Paste one or two public widget IDs from the owner dashboard.</p></div>
        <form onSubmit={loadWidgets}>
          <label htmlFor="widget-ids">Widget IDs (comma separated)</label>
          <div className="control-row"><input id="widget-ids" value={widgetIds} onChange={(event) => setWidgetIds(event.target.value)} placeholder="Paste widget ID(s)" /><button type="submit">Load widgets</button></div>
          {error && <p className="demo-error" role="alert">{error}</p>}
        </form>
      </section>
      <section className="widget-grid" aria-label="Embedded shop assistants">
        {activeIds.length ? activeIds.map((id, index) => (
          <article className="widget-card" key={`${id}-${index}`}>
            <h2>Shop assistant {index + 1}</h2>
            <iframe title={`Shop assistant ${index + 1}`} src={`http://127.0.0.1:5173/embed/${encodeURIComponent(id)}`} referrerPolicy="no-referrer" loading="lazy" />
          </article>
        )) : <div className="empty-state">Load a widget ID to try the public chat demo.</div>}
      </section>
      <footer id="about">Local preview storefront · Public widget requests do not use owner sign-in.</footer>
    </main>
  )
}
