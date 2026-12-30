import { useEffect, useRef } from 'react'
import { Sculpture } from '../Brand.jsx'

// Defer the graphics context until a full-size authentication view is visible.
export default function AuthObject({ registering }) {
  const node = useRef(null)
  const move = useRef(null)
  useEffect(() => {
    const canvas = node.current
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    let studio, frame, start, active = true
    let from = 0, pose = 0, target = 0
    function render(now) {
      if (!active || !studio || document.hidden) return
      const width = canvas.clientWidth
      if (!width) return
      if (width !== canvas.width / 2) studio.resize(width, width, 2)
      const t = reduced.matches ? 1 : Math.min(1, (now - start) / 650)
      pose = from + (target - from) * (1 - (1-t)**4)
      studio.render([{ x:.5, y:.48, size:width*.69, rx:-.33, ry:.48-.99*pose, rz:.25-.49*pose }])
      canvas.hidden = false
      canvas.dataset.ready = 'true'
      canvas.style.opacity = 1
      if (t<1) frame = requestAnimationFrame(render)
    }
    function refresh() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(render)
    }
    move.current = next => {
      from = pose
      target = Number(next)
      start = performance.now()
      refresh()
    }
    async function init() {
      if (studio || !canvas.clientWidth) return
      try {
        const { makeStudio } = await import('./sculpture.js')
        if (!active || studio) return
        studio = makeStudio(canvas)
        refresh()
      } catch { /* The pre-rendered sculpture remains visible. */ }
    }
    function lost(event) {
      event.preventDefault()
      studio = null
      delete canvas.dataset.ready
      canvas.style.opacity = 0
    }
    function resize() { if (studio) refresh(); else init() }
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', init)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      active = false
      observer.disconnect()
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', init)
      document.removeEventListener('visibilitychange', refresh)
      cancelAnimationFrame(frame)
      studio?.dispose()
      move.current = null
    }
  }, [])
  useEffect(()=>move.current?.(registering), [registering])
  return <div className="auth-object" aria-hidden="true"><canvas ref={node}/><Sculpture/></div>
}

