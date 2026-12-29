import { ownerFetch as fetch } from './ownerFetch.js'
import { useEffect, useState } from 'react'

export default function InsightsPage() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const response = await fetch('/api/insights', { signal: controller.signal })
        if (!response.ok) throw new Error()
        const result = await response.json()
        if (!controller.signal.aborted) setData(result)
      } catch {
        if (!controller.signal.aborted) setError('Could not load insights. Please try again.')
      }
    }
    load()
    return () => controller.abort()
  }, [])

  if (error) return <p role="alert" className="api-alert">{error}</p>
  if (!data) return <p role="status" className="knowledge-empty">Loading insights…</p>
  const { callbacks, pending, confirmed, openGaps } = data
  return (
    <div className="insights">
      <dl className="setup-panel insights-totals">
        <div><dt>Callback requests · all time</dt><dd>{callbacks.toLocaleString()}</dd></div>
        <div><dt>Pending appointments</dt><dd>{pending.toLocaleString()}</dd></div>
        <div><dt>Confirmed appointments</dt><dd>{confirmed.toLocaleString()}</dd></div>
      </dl>
      <section className="setup-panel" aria-labelledby="insights-gaps">
        <h2 id="insights-gaps">Top open knowledge gaps</h2>
        {openGaps.length ? (
          <table>
            <thead><tr><th scope="col">Question</th><th scope="col">Times flagged</th></tr></thead>
            <tbody>{openGaps.map(gap => (
              <tr key={gap.question}><td>{gap.question}</td><td>{gap.count.toLocaleString()}</td></tr>
            ))}</tbody>
          </table>
        ) : <p className="knowledge-empty">{callbacks || pending || confirmed
          ? 'No open knowledge gaps.'
          : 'Nothing to show yet. Callback requests, pending or confirmed appointments, and open knowledge gaps will appear here.'}</p>}
      </section>
    </div>
  )
}
