import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const root = new URL('../../', import.meta.url)
const source = (path) => readFile(new URL(path, root), 'utf8')

const [health, migration, bootstrap] = await Promise.all([
  source('app/api/health/db/route.ts'),
  source('api-event/database/migrations/2026_05_25_000001_create_rbac_auth_tables.php'),
  source('api-event/bootstrap/app.php'),
])

assert.match(health, /information_schema\.tables/i)
assert.match(health, /admin_sessions/)
assert.match(health, /role_permissions/)
assert.match(health, /events/)
assert.match(health, /event_api_nonces/)
assert.doesNotMatch(health, /ensureRbacSchema|CREATE TABLE|ALTER TABLE/i)

for (const table of [
  'regionals',
  'users',
  'roles',
  'permissions',
  'role_permissions',
  'user_roles',
  'admin_regional_access',
  'admin_sessions',
  'admin_activity_logs',
  'admin_login_history',
  'admin_invitations',
  'password_reset_tokens',
]) {
  assert.match(migration, new RegExp(`Schema::create\\('${table}'`), `migration harus membuat ${table}`)
}

for (const table of ['migrations', 'users', 'admin_sessions', 'role_permissions', 'events', 'event_api_nonces']) {
  assert.match(bootstrap, new RegExp(`['\"]${table}['\"]`), `/readyz harus memeriksa ${table}`)
}

console.log('candidate readiness contract tests passed')
