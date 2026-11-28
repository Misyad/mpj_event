import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const root = new URL('../../', import.meta.url)
const source = (path) => readFile(new URL(path, root), 'utf8')

for (const path of [
  'app/api/events/route.ts',
  'app/api/events/[id]/route.ts',
  'app/api/events/[id]/register/route.ts',
  'app/api/tickets/verify/route.ts',
]) {
  const text = await source(path)
  assert.match(text, /@\/lib\/api-event\/events/, `${path}: wajib memakai Laravel api-event`)
  assert.doesNotMatch(text, /@\/lib\/server\/events/, `${path}: legacy event DB dilarang`)
}

const paymentProof = await source('app/api/events/[id]/payment-proof/route.ts')
assert.match(paymentProof, /status:\s*410/, 'endpoint upload berbasis eventId harus ditutup 410')
assert.doesNotMatch(paymentProof, /@\/lib\/server\/events|fs\/promises|writeFile|mkdir/,
  'endpoint upload lama tidak boleh membaca DB atau menulis public storage')

const dashboard = await source('lib/server/dashboard.ts')
const regional = dashboard.match(/export async function getRegionalDashboard[\s\S]*?\n}\n\nexport async function getUserDashboard/)?.[0] ?? ''
assert.ok(regional, 'slice getRegionalDashboard tidak ditemukan')
for (const call of [
  'getAdminEventsFromApiEvent()',
  'getAdminEventParticipantsFromApiEvent(event.id)',
  'getFinanceSummaryFromApiEvent()',
]) {
  assert.ok(regional.includes(call), `dashboard regional wajib memanggil ${call}`)
}
assert.doesNotMatch(regional, /getEventsFromDb|getAdminParticipantsFromDb|getFinanceSummary\(|listPaymentMonitoring/,
  'dashboard regional tidak boleh memakai legacy DB')

const dashboardRoute = await source('app/api/dashboard/regional/route.ts')
assert.match(dashboardRoute, /requireAdminPermission\(request, 'analytics\.read', \{ regionalScopedApi: true \}\)/,
  'BFF dashboard regional wajib menggunakan scoped API guard')

console.log('public route and regional dashboard migration contract tests passed')
