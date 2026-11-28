import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..', '..')
const read = (path) => readFileSync(join(root, path), 'utf8')

function projectPayment({ paymenkuEnabled, isPaid, storedMethod, hasBankAccount }) {
  const paymentMethod = paymenkuEnabled ? storedMethod : 'manual'
  const ready = !isPaid || paymentMethod === 'gateway' || hasBankAccount
  return {
    paymentMethod,
    ready,
    message: ready ? null : 'Rekening transfer belum tersedia. Panitia perlu melengkapi konfigurasi pembayaran event ini.',
  }
}

const cases = {
  freeOff: projectPayment({ paymenkuEnabled: false, isPaid: false, storedMethod: 'manual', hasBankAccount: false }),
  manualMissing: projectPayment({ paymenkuEnabled: true, isPaid: true, storedMethod: 'manual', hasBankAccount: false }),
  manualReady: projectPayment({ paymenkuEnabled: true, isPaid: true, storedMethod: 'manual', hasBankAccount: true }),
  gatewayOn: projectPayment({ paymenkuEnabled: true, isPaid: true, storedMethod: 'gateway', hasBankAccount: false }),
  gatewayOffMissing: projectPayment({ paymenkuEnabled: false, isPaid: true, storedMethod: 'gateway', hasBankAccount: false }),
  gatewayOffReady: projectPayment({ paymenkuEnabled: false, isPaid: true, storedMethod: 'gateway', hasBankAccount: true }),
}

assert.equal(cases.freeOff.ready, true, 'event gratis wajib siap tanpa rekening')
assert.equal(cases.manualMissing.ready, false, 'manual berbayar tanpa rekening wajib unavailable')
assert.equal(cases.manualReady.ready, true, 'manual berbayar dengan rekening wajib siap')
assert.deepEqual([cases.gatewayOn.paymentMethod, cases.gatewayOn.ready], ['gateway', true],
  'gateway aktif wajib tetap siap tanpa rekening manual')
assert.deepEqual([cases.gatewayOffMissing.paymentMethod, cases.gatewayOffMissing.ready], ['manual', false],
  'gateway nonaktif tanpa rekening fallback wajib fail-closed')
assert.match(cases.gatewayOffMissing.message, /rekening transfer/i,
  'fallback yang belum siap wajib memberi alasan eksplisit')
assert.deepEqual([cases.gatewayOffReady.paymentMethod, cases.gatewayOffReady.ready], ['manual', true],
  'gateway nonaktif dengan rekening fallback wajib memakai manual')

const resource = read('api-event/app/Modules/Event/Resources/EventResource.php')
const types = read('types/index.ts')
const adapter = read('lib/api-event/events.ts')
const registerForm = read('components/RegisterForm.tsx')
const adminClient = read('components/events/EventManagementClient.tsx')
const eventService = read('api-event/app/Modules/Event/Services/EventService.php')
const adminNormalizer = read('lib/event-api.ts')
const legacyEvents = read('lib/server/events.ts')

assert.match(resource, /\$registrationPaymentReady\s*=/,
  'EventResource wajib menghitung kesiapan pembayaran')
assert.match(resource, /'registration_payment_ready'\s*=>\s*\$registrationPaymentReady/,
  'EventResource wajib mengekspos status kesiapan pembayaran')
assert.match(resource, /'registration_payment_message'\s*=>/,
  'EventResource wajib mengekspos alasan saat pembayaran belum siap')
assert.match(resource, /relationLoaded\('bankAccount'\)/,
  'kesiapan manual wajib bersumber dari relasi rekening canonical yang dimuat')

assert.match(types, /registration_payment_ready\?:\s*boolean/,
  'tipe frontend wajib membawa status kesiapan pembayaran')
assert.match(types, /registration_payment_message\?:\s*string \| null/,
  'tipe frontend wajib membawa alasan pembayaran unavailable')
assert.match(adapter, /registration_payment_ready:\s*event\.registration_payment_ready === true/,
  'adapter Laravel wajib memetakan status kesiapan secara fail-closed')
assert.match(adapter, /registration_payment_message:/,
  'adapter Laravel wajib memetakan alasan pembayaran unavailable')
assert.match(registerForm, /event\.registration_payment_ready/,
  'form wajib menghormati status kesiapan backend')
assert.match(registerForm, /event\.registration_payment_message/,
  'form wajib menampilkan alasan pembayaran unavailable')
assert.match(registerForm, /role="alert"/,
  'alasan pembayaran unavailable wajib dapat diumumkan teknologi bantu')

assert.match(adminClient, /payment_method:\s*paymentMethod/,
  'jalur pemulihan admin wajib memakai metode yang dipilih eksplisit')
assert.match(adminClient, /value=\{form\.paymentMethod\}/,
  'jalur pemulihan admin wajib menyediakan pilihan metode eksplisit')
for (const field of ['bank_name', 'account_number', 'account_name']) {
  assert.match(adminClient, new RegExp(`${field}:\\s*form\\.`),
    `jalur pemulihan admin wajib mengirim ${field}`)
}
assert.match(eventService, /persistBankAccount\(\$event, \$bankAccount\);[\s\S]*assertManualBankAccountConfigured\(\$event\);/,
  'backend wajib menyimpan rekening sebelum memvalidasi fallback manual')

for (const [name, source] of [['admin normalizer', adminNormalizer], ['legacy event mapper', legacyEvents]]) {
  assert.doesNotMatch(source, /DEFAULT_BANK_ACCOUNT/,
    `${name} dilarang membuat rekening fallback hard-coded`)
  assert.doesNotMatch(source, /account_number:\s*'1234567890'/,
    `${name} dilarang membawa nomor rekening contoh sebagai data runtime`)
}

console.log('Payment readiness contract: PASS')
