import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const root = new URL('../../', import.meta.url)
const source = async (path) => readFile(new URL(path, root), 'utf8')

const [permissions, routes, events, actions] = await Promise.all([
  source('lib/auth/permissions.ts'),
  source('api-event/routes/api_event.php'),
  source('lib/api-event/events.ts'),
  source('lib/api-event/actions.ts'),
])

for (const permission of ['events.delete', 'finance.read', 'finance.manage']) {
  assert.ok(permissions.includes(`'${permission}'`), `missing permission ${permission}`)
}
assert.match(routes, /Route::delete\('\/admin\/\{id\}'.*event\.permission:events\.delete/)
for (const line of routes.split('\n').filter((value) => value.includes('/finance/'))) {
  assert.match(line, /event\.permission:finance\.(?:read|manage)/, `finance route has event permission: ${line}`)
}
for (const line of events.split('\n').filter((value) => value.includes('/finance/') || value.includes('/finance?'))) {
  if (!line.includes('apiEventRequest')) continue
  assert.doesNotMatch(line, /admin: 'events\.(?:read|update)'/)
}
assert.match(actions, /getEventFinanceAction[\s\S]*?requireCurrentAdminPermission\('finance\.read'\)/)
assert.match(actions, /saveEventFinanceTransactionAction[\s\S]*?requireCurrentAdminPermission\('finance\.manage'\)/)
assert.match(actions, /voidEventFinanceTransactionAction[\s\S]*?requireCurrentAdminPermission\('finance\.manage'\)/)
assert.match(actions, /getFinanceRecapAction[\s\S]*?requireCurrentAdminPermission\('finance\.read'\)/)

console.log('api-event permission contract tests passed')
