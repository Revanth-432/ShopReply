import { useLayoutEffect, useRef, useState } from 'react'

export function ChatMessages({ className, messages, pending, children }) {
  const list = useRef(null)
  useLayoutEffect(() => {
    const panel = list.current
    const latest = panel.lastElementChild
    if (!latest) return
    // Keep the first item in a long catalogue visible, without moving the whole page.
    panel.scrollTop += latest.getBoundingClientRect().top - panel.getBoundingClientRect().top - 12
  }, [messages, pending])

  return <div ref={list} className={className} aria-live="polite">{children}</div>
}

export function CatalogueResults({ catalogue }) {
  const [count, setCount] = useState(3)
  const { title, items } = catalogue
  return <section className="chat-catalogue" aria-label={title}>
    <header>{title}<span>{items.length}</span></header>
    {items.slice(0, count).map((item, index) => (
      <article key={index}>
        <small>{items.length > 1 && (index + 1) + ' · '}{item.type === 'service' ? 'Service' : 'Product'}</small>
        <div><strong>{item.name}</strong><b>{item.price}</b></div>
        <span>{item.description}</span>
      </article>
    ))}
    {items.length > count && <button type="button" onClick={() => setCount(count + 3)}>Show more ({items.length - count} left)</button>}
  </section>
}
