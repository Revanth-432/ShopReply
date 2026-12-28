import { useRef } from 'react'

// A fresh random ID per mounted chat. Never share it via URLs, cookies or localStorage.
export function useChatMemory() {
  const session = useRef(null)
  function chatId() {
    if (!session.current) {
      const bytes = crypto.getRandomValues(new Uint8Array(16))
      session.current = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
    }
    return session.current
  }
  function resetChat() {
    session.current = null
  }
  return { chatId, resetChat }
}
