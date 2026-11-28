import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..', '..')
const read = (path) => readFileSync(join(root, path), 'utf8')

const service = read('api-event/app/Modules/Event/Services/PaymenkuService.php')
const middleware = read('api-event/app/Modules/Event/Middleware/VerifyPaymenkuWebhook.php')
const ticketPage = read('app/(public)/ticket/page.tsx')
const candidate = read('compose.candidate.yml')

assert.match(ticketPage, /params\.get\('token'\)/,
  'halaman tiket wajib menerima token dari query return URL')
assert.match(candidate, /PAYMENKU_RETURN_URL:[^\n]+\/ticket/,
  'Compose wajib menyediakan base return URL ke halaman tiket')
assert.match(service, /'return_url'\s*=>\s*\$this->ticketReturnUrl\(\$participant\)/,
  'create Paymenku wajib membuat return URL khusus peserta')
assert.match(service, /private function ticketReturnUrl\(EventParticipant \$participant\): string/,
  'builder return URL peserta wajib tersedia')
assert.match(service, /rawurlencode\(\$token\)/,
  'token tiket wajib di-encode sebelum dimasukkan ke URL')
assert.match(service, /['"]\?token=['"]\s*\.\s*rawurlencode\(\$token\)/,
  'return URL wajib membawa token tiket peserta')
assert.doesNotMatch(service, /'return_url'\s*=>\s*\(string\)\s*config\(/,
  'return URL generik tanpa token dilarang')

// Fixture deterministik lokal untuk mengunci exact bytes/formula. Ini bukan fixture resmi Paymenku.
const timestamp = '1700000000'
const rawBody = '{"event":"payment.status_updated","trx_id":"IDP-TEST-001","status":"paid"}'
const localSecret = 'fixture-secret'
const expectedLocalSignature = '64d9b480b7d0125e228bd4103b1e874a7dd9a5add0c90dc0d04d81918750d172'
const actualLocalSignature = createHmac('sha256', localSecret)
  .update(`${timestamp}.${rawBody}`)
  .digest('hex')
assert.equal(actualLocalSignature, expectedLocalSignature,
  'fixture lokal HMAC timestamp.raw_body harus deterministik')
assert.notEqual(
  createHmac('sha256', localSecret).update(`${timestamp}.${rawBody} `).digest('hex'),
  expectedLocalSignature,
  'perubahan satu byte raw body wajib mengubah signature',
)

assert.ok(middleware.indexOf('$request->getContent()') < middleware.indexOf('hash_hmac'),
  'raw body wajib dibaca sebelum verifikasi signature')
assert.match(middleware, /hash_hmac\('sha256', \$timestamp\.'\.'\.\$rawBody,/,
  'formula middleware wajib persis timestamp + titik + raw body')
assert.match(middleware, /hash_equals\(\$expected, strtolower\(\$signature\)\)/,
  'signature wajib dibandingkan constant-time')

console.log('Paymenku return URL and documented HMAC contract: PASS')
