import assert from 'node:assert/strict'
import { assertSameOriginMutation } from '../../lib/auth/same-origin.ts'

function headers(values = {}) {
  const normalized = new Map(Object.entries(values).map(([key, value]) => [key.toLowerCase(), value]))
  return { get: (name) => normalized.get(name.toLowerCase()) ?? null }
}

function request(method, values = {}, protocol = 'https:') {
  return { method, headers: headers(values), nextUrl: { protocol } }
}

assert.doesNotThrow(() => assertSameOriginMutation(request('GET')))
assert.doesNotThrow(() => assertSameOriginMutation(request('POST', {
  origin: 'https://event.example.test',
  host: 'event.example.test',
  'sec-fetch-site': 'same-origin',
})))
assert.doesNotThrow(() => assertSameOriginMutation(request('PATCH', {
  origin: 'https://event.example.test',
  'x-forwarded-host': 'event.example.test',
  'x-forwarded-proto': 'https',
})))
assert.throws(() => assertSameOriginMutation(request('POST', {
  origin: 'https://evil.example.test',
  host: 'event.example.test',
  'sec-fetch-site': 'cross-site',
})), /CSRF/)
assert.throws(() => assertSameOriginMutation(request('POST', {
  host: 'event.example.test',
})), /CSRF/)
assert.throws(() => assertSameOriginMutation(request('DELETE', {
  origin: 'https://event.example.test',
  host: 'event.example.test',
  'sec-fetch-site': 'cross-site',
})), /CSRF/)

console.log('same-origin security tests passed')
