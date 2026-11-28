type HeaderReader = {
  get(name: string): string | null
}

type OriginCheckedRequest = {
  method: string
  headers: HeaderReader
  nextUrl?: { protocol?: string }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

function firstHeaderValue(value: string | null): string | null {
  const first = value?.split(',')[0]?.trim()
  return first || null
}

function normalizeOrigin(value: string): string | null {
  try {
    return new URL(value).origin
  } catch {
    return null
  }
}

function expectedOrigin(request: OriginCheckedRequest): string | null {
  const configured = process.env.MPJ_APP_ORIGIN || process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL
  if (configured) return normalizeOrigin(configured)

  const host = firstHeaderValue(request.headers.get('x-forwarded-host'))
    ?? firstHeaderValue(request.headers.get('host'))
  if (!host || /[\s/@\\]/.test(host)) return null

  const forwardedProto = firstHeaderValue(request.headers.get('x-forwarded-proto'))
  const protocol = forwardedProto ?? request.nextUrl?.protocol?.replace(/:$/, '') ?? 'https'
  if (protocol !== 'http' && protocol !== 'https') return null

  return normalizeOrigin(`${protocol}://${host}`)
}

/**
 * Reject cookie-authenticated unsafe requests unless the browser proves an
 * exact same-origin navigation. This is the centralized CSRF gate for route
 * handlers and the additional defense for Server Actions.
 */
export function assertSameOriginMutation(request: OriginCheckedRequest): void {
  if (SAFE_METHODS.has(String(request.method).toUpperCase())) return

  const origin = request.headers.get('origin')
  const expected = expectedOrigin(request)
  const fetchSite = request.headers.get('sec-fetch-site')?.toLowerCase()

  if (!origin || origin === 'null' || !expected || normalizeOrigin(origin) !== expected) {
    throw new Error('CSRF: request origin tidak valid')
  }
  if (fetchSite && fetchSite !== 'same-origin') {
    throw new Error('CSRF: request bukan same-origin')
  }
}
