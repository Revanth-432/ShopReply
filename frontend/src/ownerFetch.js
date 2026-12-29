// Only owner requests use this wrapper. Public visitor tokens are unrelated.
let currentEmail
let refresh

export function setOwnerEmail(email) {
  currentEmail = email
}

async function refreshToken(email) {
  const me = await fetch('/api/auth/me')
  if (!me.ok) return
  if ((await me.json()).user?.email !== email) {
    window.location.reload()
    return
  }
  const response = await fetch('/api/auth/csrf')
  if (response.ok) return (await response.json()).csrfToken
}

export async function ownerFetch(url, options = {}) {
  const email = currentEmail
  const authForm = url === '/api/auth/login' || url === '/api/auth/register'
  let response = await fetch(url, options)
  const headers = new Headers(options.headers)
  // Only this explicit middleware rejection proves the operation never ran.
  if (response.status === 403 && headers.has('X-CSRF-Token') &&
      (await response.clone().json().catch(() => null))?.code === 'CSRF_INVALID' &&
      (email || authForm) && currentEmail === email) {
    refresh ??= refreshToken(email).finally(() => { refresh = undefined })
    const token = await refresh
    if (token && currentEmail === email && !options.signal?.aborted) {
      window.dispatchEvent(new CustomEvent('shopreply-token', { detail: token }))
      headers.set('X-CSRF-Token', token)
      response = await fetch(url, { ...options, headers })
    }
  }
  if (response.status === 401 && !authForm && email && email === currentEmail) window.location.reload()
  return response
}
