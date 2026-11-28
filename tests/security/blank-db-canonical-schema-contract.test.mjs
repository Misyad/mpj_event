import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const read = (path) => readFileSync(join(root, path), 'utf8')

const core = read('api-event/database/migrations/2026_05_26_000001_create_event_core_tables.php')
const support = read('api-event/database/migrations/2026_05_27_000001_create_event_module_support_tables.php')
const canonical = read('api-event/database/migrations/2026_11_04_000004_canonicalize_identity_finance_and_rbac.php')
const consoleRoutes = read('api-event/routes/console.php')
const entrypoint = read('api-event/docker/entrypoint.sh')
const bootstrap = read('api-event/bootstrap/app.php')
const financeRoutes = read('api-event/routes/api_event.php')
const financeService = read('api-event/app/Modules/Event/Services/FinanceService.php')
const financeResource = read('api-event/app/Modules/Event/Resources/FinanceTransactionResource.php')
const financeRequest = read('api-event/app/Modules/Event/Requests/FinanceTransactionRequest.php')
const financeClient = read('lib/api-event/events.ts')

assert.doesNotMatch(core, /Schema::(?:create|hasTable)\('admin_users'/)
assert.match(core, /foreign\('created_by'\)->references\('id'\)->on\('users'\)/)
assert.match(core, /foreign\('verified_by'\)->references\('id'\)->on\('users'\)/)

assert.match(support, /Schema::create\('event_finance_categories'/)
assert.match(support, /category_id/)
assert.match(support, /proof_path/)
assert.match(support, /foreign\('created_by'\)->references\('id'\)->on\('users'\)/)
assert.match(support, /unique\(\['payment_id'\]/)

for (const token of [
  "Schema::hasTable('admin_users')",
  "DB::table('events')",
  "DB::table('payments')",
  "DB::table('users')->insert",
  "events_created_by_foreign",
  "payments_verified_by_foreign",
  "event_finance_categories",
  "role-super-admin",
  "finance.manage",
]) {
  assert.match(canonical, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
}
assert.doesNotMatch(canonical, /Admin123|superadmin@mpj\.local/)

assert.match(consoleRoutes, /event:bootstrap-super-admin/)
for (const name of [
  'MPJ_BOOTSTRAP_SUPER_ADMIN_ID',
  'MPJ_BOOTSTRAP_SUPER_ADMIN_NAME',
  'MPJ_BOOTSTRAP_SUPER_ADMIN_EMAIL',
  'MPJ_BOOTSTRAP_SUPER_ADMIN_PASSWORD_HASH',
]) {
  assert.match(consoleRoutes, new RegExp(name))
}
assert.match(consoleRoutes, /\^scrypt:\[a-f0-9\]/)
assert.doesNotMatch(consoleRoutes, /Admin123|superadmin@mpj\.local/)
assert.match(entrypoint, /MPJ_BOOTSTRAP_SUPER_ADMIN.*true/)
assert.match(entrypoint, /event:bootstrap-super-admin/)

for (const table of ['roles', 'permissions', 'user_roles', 'event_finance_categories', 'event_finance_transactions', 'payments']) {
  assert.match(bootstrap, new RegExp(`['"]${table}['"]`))
}

assert.match(financeRoutes, /finance\/categories.*finance\.read/)
assert.match(financeService, /function categories/)
assert.match(financeService, /category_id/)
assert.match(financeResource, /category_id/)
assert.match(financeResource, /category_name/)
assert.match(financeResource, /proof_path/)
assert.match(financeRequest, /category_id/)
assert.match(financeRequest, /min:1/)
assert.match(financeClient, /event\/finance\/categories/)
assert.doesNotMatch(financeClient, /categories: \[\]/)

console.log('blank DB canonical schema contract: PASS')
