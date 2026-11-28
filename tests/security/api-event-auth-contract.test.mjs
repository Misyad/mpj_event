import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const root = new URL('../../', import.meta.url)
const client = readFileSync(new URL('lib/api-event/client.ts', root), 'utf8')
const events = readFileSync(new URL('lib/api-event/events.ts', root), 'utf8')
const auth = readFileSync(new URL('api-event/app/Modules/Event/Middleware/EventApiAuth.php', root), 'utf8')
const permission = readFileSync(new URL('api-event/app/Modules/Event/Middleware/EventApiPermission.php', root), 'utf8')
const routes = readFileSync(new URL('api-event/routes/api_event.php', root), 'utf8')
const migration = readFileSync(new URL('api-event/database/migrations/2026_11_04_000002_add_event_security_guards.php', root), 'utf8')

for (const token of [
  "'v2'", 'timestamp', 'nonce', 'method', 'requestUrl.pathname', 'canonicalQuery', 'bodyHash', 'actor',
]) assert.ok(client.includes(token), `missing canonical signer field: ${token}`)
assert.match(client, /hasPermission\(session\.permissions, init\.admin\)/)
assert.match(client, /secret\.length < 32/)
assert.match(auth, /strlen\(\$secret\) < 32/)
assert.match(client, /session_id: session\.sessionId/)
assert.match(client, /permission: init\.admin/)
const posterUpload = events.match(/export async function uploadAdminEventPosterWithApiEvent[\s\S]*?\n}/)?.[0] ?? ''
assert.match(posterUpload, /body: file/)
assert.match(posterUpload, /'content-type': 'application\/octet-stream'/)
assert.doesNotMatch(posterUpload, /FormData/)

const paymentProofUpload = events.match(/export async function uploadPaymentProofWithApiEvent[\s\S]*?\n}/)?.[0] ?? ''
assert.match(paymentProofUpload, /body: file/)
assert.match(paymentProofUpload, /'content-type': 'application\/octet-stream'/)
assert.match(paymentProofUpload, /encodeURIComponent\(qrToken\)/)
assert.doesNotMatch(paymentProofUpload, /FormData/)
assert.match(routes, /payment\/proof\/\{qrToken\}/)

assert.match(auth, /server->get\('REQUEST_METHOD'/)
assert.match(auth, /server->get\('REQUEST_URI'/)
assert.match(auth, /explode\('\?', \$rawUri, 2\)/)
assert.doesNotMatch(auth, /getQueryString\(\)/)
assert.doesNotMatch(auth, /getPathInfo\(\)/)

for (const token of [
  "where('s.id', $actor['session_id'])",
  "where('s.user_id', $actor['sub'])",
  "where('s.role_code', $actor['role'])",
  "whereNull('s.revoked_at')",
  "where('u.status', 'active')",
  "whereIn('p.code', ['*', $actor['permission']])",
  "where('ara.regional_id', $actor['region_id'])",
  "where('rg.status', 'active')",
]) assert.ok(auth.includes(token), `missing DB-freshness guard: ${token}`)

assert.match(auth, /DB::table\('event_api_nonces'\)->insert/)
assert.match(migration, /\$table->uuid\('nonce'\)->primary\(\)/)
assert.match(permission, /\(\$actor\['permission'\] \?\? null\) !== \$requiredPermission/)

const protectedRoutes = routes.split('\n').filter((line) => line.includes('Route::') && line.includes('/admin'))
assert.ok(protectedRoutes.length > 0)
for (const route of protectedRoutes) {
  assert.match(route, /event\.permission:/, `admin route lacks exact permission middleware: ${route}`)
}

console.log('api-event auth contract tests passed')
