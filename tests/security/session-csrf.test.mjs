import assert from 'node:assert/strict'

process.env.AUTH_CSRF_SECRET = 'test-only-csrf-secret-with-at-least-32-bytes'
const {
  assertSessionCsrf,
  createSessionCsrfToken,
} = await import('../../lib/auth/session-csrf.ts')

function headers(values = {}) {
  const normalized = new Map(Object.entries(values).map(([key, value]) => [key.toLowerCase(), value]))
  return { get: (name) => normalized.get(name.toLowerCase()) ?? null }
}

function cookies(values = {}) {
  return { get: (name) => values[name] === undefined ? undefined : { value: values[name] } }
}

function request(method, headerValues = {}, cookieValues = {}) {
  return { method, headers: headers(headerValues), cookies: cookies(cookieValues) }
}

const session = {
  sessionId: 'session-1',
  userId: 'user-1',
  role: 'regional-admin',
}
const token = createSessionCsrfToken(session)

assert.doesNotThrow(() => assertSessionCsrf(request('GET'), session))
assert.doesNotThrow(() => assertSessionCsrf(request('POST', {
  'x-csrf-token': token,
}, {
  mpj_csrf: token,
}), session))

assert.throws(() => assertSessionCsrf(request('POST', {}, {
  mpj_csrf: token,
}), session), /CSRF/)
assert.throws(() => assertSessionCsrf(request('PATCH', {
  'x-csrf-token': 'v1.invalid',
}, {
  mpj_csrf: token,
}), session), /CSRF/)
assert.throws(() => assertSessionCsrf(request('DELETE', {
  'x-csrf-token': token,
}, {
  mpj_csrf: token,
}), {
  ...session,
  sessionId: 'session-2',
}), /CSRF/)

console.log('session-bound CSRF tests passed')
