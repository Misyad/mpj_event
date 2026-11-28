import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..', '..')
const read = (path) => readFileSync(join(root, path), 'utf8')

const bankAccountModelPath = 'api-event/app/Modules/Event/Models/BankAccount.php'
assert.ok(existsSync(join(root, bankAccountModelPath)),
  'backend wajib memiliki model rekening bank canonical')

const bankAccountModel = read(bankAccountModelPath)
const eventModel = read('api-event/app/Modules/Event/Models/Event.php')
const storeRequest = read('api-event/app/Modules/Event/Requests/StoreEventRequest.php')
const eventService = read('api-event/app/Modules/Event/Services/EventService.php')
const eventResource = read('api-event/app/Modules/Event/Resources/EventResource.php')
const eventsAdapter = read('lib/api-event/events.ts')
const apiConstants = read('lib/api-event/constants.ts')
const registerForm = read('components/RegisterForm.tsx')

assert.match(bankAccountModel, /protected \$table\s*=\s*'bank_accounts'/,
  'model rekening wajib memakai tabel bank_accounts')
assert.match(eventModel, /function bankAccount\(\): BelongsTo/,
  'event wajib memiliki relasi rekening canonical')

for (const field of ['bank_name', 'account_number', 'account_name']) {
  assert.match(storeRequest, new RegExp(`'bank_account\\.${field}'`),
    `request event wajib memvalidasi bank_account.${field}`)
}
assert.match(storeRequest, /Rekening transfer wajib diisi untuk event berbayar dengan metode manual/,
  'backend wajib menolak event manual berbayar tanpa rekening lengkap')

assert.match(eventService, /persistBankAccount/,
  'service event wajib mempersist rekening dalam transaksi event')
assert.equal((eventService.match(/fresh\(\['speaker', 'customFields', 'bankAccount', 'gatewayCredential'\]\)/g) ?? []).length, 4,
  'semua response mutation event wajib eager-load rekening dan credential canonical')
assert.match(eventResource, /'bank_account'\s*=>/,
  'resource event wajib mengembalikan rekening canonical')

assert.match(eventsAdapter, /bank_account:\s*normalizeBankAccount\(event\.bank_account\)/,
  'adapter frontend wajib hanya menerima rekening dari API')
assert.doesNotMatch(eventsAdapter, /bank_account:[^\n]*API_EVENT_DEFAULT_BANK_ACCOUNT/,
  'adapter frontend dilarang mengganti rekening API yang hilang dengan fallback hard-coded')
assert.doesNotMatch(apiConstants, /API_EVENT_DEFAULT_BANK_ACCOUNT/,
  'konstanta rekening dummy hard-coded wajib dihapus dari source')
assert.match(eventsAdapter, /bank_account:\s*normalizeBankAccount\(payload\.bank_account\)/,
  'payload admin wajib meneruskan rekening nested ke Laravel')

const paymentReadinessExpression = registerForm.match(/const hasManualBankAccount\s*=\s*([^\n]+)/)?.[1]
assert.ok(paymentReadinessExpression, 'form wajib memiliki keputusan kesiapan pembayaran')
const paymentReady = (isPaid, usesGateway, hasBankAccount) => Function(
  'event',
  'usesGateway',
  `return ${paymentReadinessExpression}`,
)({ is_paid: isPaid, bank_account: hasBankAccount ? {} : null }, usesGateway)
assert.equal(paymentReady(false, false, false), true,
  'event gratis wajib dapat dilanjutkan tanpa rekening')
assert.equal(paymentReady(true, false, false), false,
  'event manual berbayar tanpa rekening wajib fail-closed')
assert.equal(paymentReady(true, false, true), true,
  'event manual berbayar dengan rekening wajib siap')
assert.equal(paymentReady(true, true, false), true,
  'gateway aktif tidak memerlukan rekening manual')
assert.match(registerForm, /canContinueToPayment[\s\S]*&& hasManualBankAccount/,
  'form wajib menerapkan keputusan kesiapan pembayaran sebelum submit')
assert.match(registerForm, /event\.is_paid && !usesGateway && registeredParticipant && registeredBankAccount/,
  'UI transfer hanya boleh dereference rekening respons registrasi setelah guard non-null')

console.log('Manual bank account contract: PASS')
