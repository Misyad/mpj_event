import { createHmac, timingSafeEqual } from 'node:crypto'

export const CSRF_COOKIE_NAME = 'mpj_csrf'
export const CSRF_HEADER_NAME = 'x-csrf-token'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

type SessionCsrfIdentity = {
  sessionId: string
  userId: string
  role: string
}

type CsrfRequest = {
  method: string
  headers: { get(name: string): string | null }
  cookies: { get(name: string): { value: string } | undefined }
}

type CookieReader = CsrfRequest['cookies']

function csrfSecret(): string {
  const secret = process.env.AUTH_CSRF_SECRET || process.env.AUTH_TOKEN_SECRET || ''
  if (secret.length < 32) throw new Error('AUTH_CSRF_SECRET belum dikonfigurasi dengan aman')
  return secret
}

function sessionBinding(session: SessionCsrfIdentity): string {
  return `${session.sessionId}\n${session.userId}\n${session.role}`
}

function equalToken(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left)
  const rightBuffer = Buffer.from(right)
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer)
}

export function createSessionCsrfToken(session: SessionCsrfIdentity): string {
  const digest = createHmac('sha256', csrfSecret()).update(sessionBinding(session)).digest('base64url')
  return `v1.${digest}`
}

export function assertSessionCsrf(request: CsrfRequest, session: SessionCsrfIdentity): void {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return

  const cookieToken = request.cookies.get(CSRF_COOKIE_NAME)?.value ?? ''
  const headerToken = request.headers.get(CSRF_HEADER_NAME)?.trim() ?? ''
  const expectedToken = createSessionCsrfToken(session)

  if (!cookieToken || !headerToken || !equalToken(cookieToken, headerToken) || !equalToken(headerToken, expectedToken)) {
    throw new Error('CSRF validation failed')
  }
}

export function assertSessionCsrfCookie(cookies: CookieReader, session: SessionCsrfIdentity): void {
  const cookieToken = cookies.get(CSRF_COOKIE_NAME)?.value ?? ''
  const expectedToken = createSessionCsrfToken(session)
  if (!cookieToken || !equalToken(cookieToken, expectedToken)) {
    throw new Error('CSRF validation failed')
  }
}
