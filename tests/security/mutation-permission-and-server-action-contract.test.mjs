import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const root = new URL('../../', import.meta.url)
const source = (path) => readFile(new URL(path, root), 'utf8')

function assertOrdered(text, needles, label) {
  let cursor = -1
  for (const needle of needles) {
    const index = text.indexOf(needle, cursor + 1)
    assert.notEqual(index, -1, `${label}: tidak menemukan ${needle}`)
    assert.ok(index > cursor, `${label}: urutan salah pada ${needle}`)
    cursor = index
  }
}

const rbac = await source('lib/server/rbac.ts')
const optionalServerAction = rbac.match(
  /export async function getOptionalPublicServerActionSession\(\)[\s\S]*?\n}\n/,
)?.[0] ?? ''
assert.ok(optionalServerAction, 'helper sesi-opsional Server Action wajib tersedia')
assertOrdered(optionalServerAction, [
  'getCurrentAdminSession(AUTH_ROLES.user)',
  'requireSameOriginServerAction()',
  'assertSessionCsrfCookie(cookieStore, session)',
], 'optional public Server Action gate')

const actions = await source('lib/api-event/actions.ts')
const registrationAction = actions.match(
  /export async function registerEventAction[\s\S]*?\n}\n/,
)?.[0] ?? ''
assert.ok(registrationAction, 'registerEventAction tidak ditemukan')
assertOrdered(registrationAction, [
  'getOptionalPublicServerActionSession()',
  'getPublicUserProfile(session.userId)',
  'registerEventWithApiEvent(eventId,',
], 'authenticated registration action')
assert.match(registrationAction, /registration_path\s*===\s*'NIAM'[\s\S]*profile\.niam/,
  'registrasi NIAM bersesi wajib memakai NIAM profil DB')
assert.match(registrationAction, /full_name:\s*profile\.fullName/,
  'registrasi umum bersesi wajib memakai nama profil DB')
assert.match(registrationAction, /whatsapp:\s*profile\.whatsapp/,
  'registrasi umum bersesi wajib memakai WhatsApp profil DB')

for (const [path, permission] of [
  ['app/api/events/[id]/finance/transactions/route.ts', 'finance.manage'],
  ['app/api/events/[id]/finance/transactions/[transactionId]/route.ts', 'finance.manage'],
  ['app/api/events/[id]/finance/transactions/[transactionId]/void/route.ts', 'finance.manage'],
  ['app/api/admin/uploads/finance-proof/route.ts', 'finance.manage'],
  ['app/api/admin/events/[id]/participants/[participantId]/confirm/route.ts', 'participants.verify'],
  ['app/api/admin/events/[id]/route.ts', 'events.delete'],
]) {
  const text = await source(path)
  assert.ok(text.includes(`requireAdminPermission(request, '${permission}'`),
    `${path}: mutation wajib memakai ${permission}`)
}

console.log('mutation permission and Server Action contract tests passed')
