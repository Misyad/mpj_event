import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const root = new URL('../../', import.meta.url)
const source = (path) => readFile(new URL(path, root), 'utf8')

const laravelRoutes = [
  'app/api/events/[id]/finance/transactions/route.ts',
  'app/api/events/[id]/finance/transactions/[transactionId]/route.ts',
  'app/api/events/[id]/finance/transactions/[transactionId]/void/route.ts',
  'app/api/events/[id]/finance/summary/route.ts',
  'app/api/events/[id]/finance/export/route.ts',
  'app/api/finance/events/summary/route.ts',
  'app/api/finance/events/recap/route.ts',
]

for (const path of laravelRoutes) {
  const text = await source(path)
  assert.match(text, /@\/lib\/api-event\/events/, `${path}: wajib memakai Laravel api-event`)
  assert.doesNotMatch(text, /@\/lib\/server\/finance/, `${path}: direct DB finance dilarang`)
  assert.doesNotMatch(text, /requireAdminPermission\(request, 'events\.read'/, `${path}: finance wajib permission granular`)
}

for (const path of [
  'app/api/events/[id]/finance/transactions/route.ts',
  'app/api/events/[id]/finance/transactions/[transactionId]/route.ts',
  'app/api/events/[id]/finance/transactions/[transactionId]/void/route.ts',
]) {
  const text = await source(path)
  assert.match(text, /'finance\.manage'/, `${path}: mutasi wajib finance.manage`)
}

for (const path of [
  'app/api/events/[id]/finance/summary/route.ts',
  'app/api/events/[id]/finance/export/route.ts',
  'app/api/finance/events/summary/route.ts',
  'app/api/finance/events/recap/route.ts',
]) {
  const text = await source(path)
  assert.match(text, /'finance\.read'/, `${path}: pembacaan wajib finance.read`)
}

const monitoring = await source('app/api/finance/payments/route.ts')
assert.doesNotMatch(monitoring, /@\/lib\/server\/finance/, 'payment monitoring tidak boleh membaca DB Next')
assert.match(monitoring, /'finance\.read'/)
assert.match(monitoring, /status:\s*410/, 'payment monitoring wajib fail-closed sampai boundary Laravel tersedia')

console.log('finance Laravel boundary contract tests passed')
