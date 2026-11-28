import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..', '..')
const read = (path) => readFileSync(join(root, path), 'utf8')

const registerForm = read('components/RegisterForm.tsx')
const registrationService = read('api-event/app/Modules/Event/Services/RegistrationService.php')
const paymentReadiness = read('api-event/app/Modules/Event/Services/EventPaymentReadiness.php')
const participantResource = read('api-event/app/Modules/Event/Resources/ParticipantResource.php')

assert.doesNotMatch(registerForm, /Math\.random|generateUniqueCode|useState\(generateUniqueCode\)/,
  'browser dilarang membuat kode unik invoice')
assert.match(registrationService, /\$uniqueAmount\s*=\s*\$event->is_paid[\s\S]*?random_int\(1,\s*999\)/,
  'backend wajib menetapkan nominal manual termasuk kode unik')
assert.match(registrationService, /'unique_amount'\s*=>\s*\$uniqueAmount/,
  'nominal resmi wajib disimpan pada peserta')
assert.match(registrationService, /'amount'\s*=>\s*\$uniqueAmount/,
  'nominal resmi yang sama wajib disimpan pada ledger payment')
assert.match(participantResource, /'unique_amount'\s*=>\s*\(int\)\s*\$this->unique_amount/,
  'API peserta wajib mengembalikan total invoice resmi')
assert.match(registrationService, /event\.bankAccount/,
  'respons registrasi manual wajib eager-load rekening canonical event')
assert.match(registrationService, /EventPaymentReadiness::class\)->evaluate\(\$event\)[\s\S]*?\$this->reject/,
  'registrasi wajib menolak pembayaran yang gagal pada evaluator canonical')
assert.match(paymentReadiness, /payment_method === 'manual'[\s\S]*manualReadiness\(\$event\)/,
  'evaluator canonical wajib memisahkan readiness pembayaran manual')
assert.match(paymentReadiness, /\$account->is_active[\s\S]*bank_name[\s\S]*account_number[\s\S]*account_name/,
  'rekening manual wajib aktif dan lengkap sebelum invoice diterbitkan')
assert.match(registerForm, /registeredParticipant\.unique_amount/,
  'UI invoice wajib memakai total dari peserta hasil registrasi')
assert.match(registerForm, /formatRupiah\(invoiceBasePrice\)/,
  'breakdown harga invoice wajib memakai event dari respons registrasi')
assert.match(registerForm, /registeredParticipant\.event\?\.bank_account/,
  'UI invoice wajib memakai rekening dari respons registrasi')
assert.match(registerForm, /uploadPaymentProof\(registeredParticipant\.qr_token,\s*form\.proofFile\)/,
  'upload bukti wajib memakai token peserta yang sudah diregistrasikan')
assert.match(registerForm, /Buat Invoice Pembayaran/,
  'registrasi manual harus dilakukan sebelum invoice ditampilkan')
assert.match(registerForm, /const registrationLocked\s*=\s*Boolean\(registeredParticipant\)/,
  'form wajib mengunci identitas setelah invoice backend diterbitkan')
assert.match(registerForm, /disabled=\{registrationLocked\}/,
  'navigasi kembali ke form identitas wajib dinonaktifkan setelah invoice diterbitkan')

const submitRegistration = registerForm.match(/async function submitRegistration\(\)[\s\S]*?\n  }\n\n  async function/)?.[0] ?? ''
assert.ok(submitRegistration, 'fungsi registrasi dan fungsi upload terpisah wajib tersedia')
assert.doesNotMatch(submitRegistration, /uploadPaymentProof\(/,
  'submit registrasi dilarang sekaligus mengunggah bukti sebelum invoice backend tampil')

console.log('Manual backend invoice contract: PASS')
