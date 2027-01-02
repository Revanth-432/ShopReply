import { useLayoutEffect, useRef, useState } from 'react'

const interval = 4000

// One read at a time. A write, manual refresh or unmount cancels the old
// read so a delayed response cannot replace a newly sent message.
export function useConversation({ url, request, token, busy, setVerification }) {
  const [messages, setMessages] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [revision, setRevision] = useState(0)
  const loadedRevision = useRef(-1)
  const list = useRef(null)
  const following = useRef(true)

  function refresh() {
    setLoading(true)
    setLoadError('')
    setRevision(value => value + 1)
  }

  useLayoutEffect(() => {
    if (busy) return
    let timer, pending, stopped = false
    let visible = !document.hidden
    let inFrame = true
    let delay = interval

    async function read() {
      if (stopped || pending || !visible || !inFrame) return
      const controller = new AbortController()
      pending = controller
      const { signal } = controller
      const timeout = setTimeout(() => controller.abort(), 15000)
      try {
        const response = await request(url, {
          signal, cache: 'no-store',
          ...(token !== undefined && {
            credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
            headers: { 'X-Conversation-Token': token },
          }),
        })
        const data = await response.json().catch(() => null)
        if (pending !== controller) return
        const thread = token === undefined ? data?.conversation : data
        if (!response.ok || !Array.isArray(thread?.messages)) {
          if ([401, 403, 404].includes(response.status)) stopped = true
          if (response.status === 429) delay = 60000
          throw new Error(data?.error || 'Could not refresh the conversation.')
        }
        setMessages(thread.messages)
        setVerification?.(thread.verification || null)
        setLoadError('')
        delay = interval
      } catch (error) {
        if (pending !== controller) return
        setLoadError(signal.aborted ? 'Conversation refresh timed out.' : error.message)
        delay = Math.min(delay * 2, 60000)
      } finally {
        clearTimeout(timeout)
        if (pending === controller) {
          pending = null
          loadedRevision.current = revision
          setLoading(false)
          if (!stopped) timer = setTimeout(read, delay)
        }
      }
    }

    function pause() {
      clearTimeout(timer)
      pending?.abort()
      pending = null
    }
    function visibilityChanged() {
      visible = !document.hidden
      pause()
      if (visible && inFrame) read()
    }
    // A collapsed launcher hides its iframe without hiding the parent tab.
    let observer
    if (window !== window.top && window.IntersectionObserver) {
      observer = new IntersectionObserver(([entry]) => {
        if (inFrame === entry.isIntersecting) return
        inFrame = entry.isIntersecting
        visibilityChanged()
      })
      observer.observe(document.documentElement)
    }
    document.addEventListener('visibilitychange', visibilityChanged)
    if (loadedRevision.current !== revision) read()
    else timer = setTimeout(read, interval)
    return () => {
      stopped = true
      pause()
      observer?.disconnect()
      document.removeEventListener('visibilitychange', visibilityChanged)
    }
  }, [url, request, token, busy, revision, setVerification])

  const { id: latestId, sender } = messages.at(-1) || {}
  useLayoutEffect(() => {
    const panel = list.current
    if (panel && latestId && (following.current || sender === (token === undefined ? 'owner' : 'visitor'))) {
      panel.scrollTop = panel.scrollHeight
      following.current = true
    }
  }, [latestId, sender, token])

  function onScroll({ currentTarget: panel }) {
    following.current = panel.scrollHeight - panel.scrollTop - panel.clientHeight < 32
  }

  return { messages, setMessages, loading, loadError, refresh, listProps: { ref: list, onScroll } }
}
