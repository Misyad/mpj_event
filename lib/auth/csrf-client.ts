const CSRF_COOKIE_NAME = 'mpj_csrf'
const CSRF_HEADER_NAME = 'x-csrf-token'
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

function csrfCookie(): string {
  if (typeof document === 'undefined') return ''
  const prefix = `${CSRF_COOKIE_NAME}=`
  const cookie = document.cookie
    .split(';')
    .map((item) => item.trim())
    .find((item) => item.startsWith(prefix))
  return cookie ? decodeURIComponent(cookie.slice(prefix.length)) : ''
}

export function csrfFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const method = String(init.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
  if (SAFE_METHODS.has(method)) return fetch(input, init)

  const token = csrfCookie()
  const headers = new Headers(init.headers)
  if (token) headers.set(CSRF_HEADER_NAME, token)
  return fetch(input, { ...init, headers })
}
