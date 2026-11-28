import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..', '..')
const read = (path) => readFileSync(join(root, path), 'utf8')

const feature = read('api-event/app/Modules/Event/Support/PaymenkuFeature.php')
const services = read('api-event/config/services.php')
const storeRequest = read('api-event/app/Modules/Event/Requests/StoreEventRequest.php')
const eventService = read('api-event/app/Modules/Event/Services/EventService.php')
const eventResource = read('api-event/app/Modules/Event/Resources/EventResource.php')
const paymentResource = read('api-event/app/Modules/Event/Resources/PaymentResource.php')
const registration = read('api-event/app/Modules/Event/Services/RegistrationService.php')
const paymentReadiness = read('api-event/app/Modules/Event/Services/EventPaymentReadiness.php')
const paymenku = read('api-event/app/Modules/Event/Services/PaymenkuService.php')
const client = read('api-event/app/Modules/Event/Services/PaymenkuClient.php')
const middleware = read('api-event/app/Modules/Event/Middleware/VerifyPaymenkuWebhook.php')
const controller = read('api-event/app/Modules/Event/Controllers/PaymentGatewayController.php')
const routes = read('api-event/routes/api_event.php')
const events = read('lib/api-event/events.ts')
const statusRoute = read('app/api/paymenku/status/route.ts')
const legacyWebhookRoute = read('app/api/paymenku/webhook/route.ts')
const eventForm = read('app/admin/events/new/page.tsx')
const readme = read('README.md')
const envExample = read('.env.example')
const candidate = read('compose.candidate.yml')

assert.match(services, /'enabled'\s*=>\s*env\('PAYMENKU_ENABLED',\s*false\)/,
  'PAYMENKU_ENABLED wajib default false di Laravel')
assert.match(feature, /config\('services\.paymenku\.enabled',\s*false\)/,
  'feature gate wajib fail closed')
assert.match(feature, /Paymenku sedang dinonaktifkan/,
  'feature gate wajib memiliki pesan operasional yang jelas')

assert.match(storeRequest, /PaymenkuFeature/,
  'backend wajib menolak konfigurasi event gateway saat Paymenku OFF')
assert.match(eventService, /PaymenkuFeature::enabled\(\)\s*&&[\s\S]*gateway_credential_id/,
  'edit parsial event gateway lama tidak boleh mewajibkan credential saat Paymenku OFF')
assert.doesNotMatch(eventResource, /paymenku_enabled/,
  'status feature gate tidak boleh dibocorkan lewat resource event publik')
assert.match(eventResource, /:\s*'manual'/,
  'event gateway lama wajib turun aman ke transfer manual saat OFF')
assert.match(paymentResource, /PaymenkuFeature::enabled\(\)/,
  'respons payment wajib mengikuti feature gate')
assert.match(paymentResource, /\$paymenkuEnabled\s*\?\s*\$this->checkout_url\s*:\s*null/,
  'checkout URL lama wajib disembunyikan saat Paymenku OFF')
assert.match(paymentResource, /'reference_id'\s*=>\s*\$paymenkuEnabled\s*\?\s*\$this->external_ref\s*:\s*null/,
  'reference provider lama wajib disembunyikan saat Paymenku OFF')
assert.match(paymentResource, /\$paymenkuEnabled\s*\?\s*data_get\(/,
  'QR Paymenku lama wajib disembunyikan saat Paymenku OFF')

assert.match(registration, /EventPaymentReadiness::class\)->evaluate\(\$event\)/,
  'registrasi wajib memakai evaluator kesiapan pembayaran canonical')
assert.match(paymentReadiness, /PaymenkuFeature::enabled\(\)[\s\S]*gateway_provider !== 'paymenku'/,
  'evaluator gateway wajib memeriksa feature flag dan provider Paymenku')
assert.match(paymentReadiness, /channel_code[\s\S]*credentialMatchesEvent/,
  'evaluator gateway wajib memeriksa channel dan credential sesuai scope event')
assert.match(registration, /payment\?->provider === 'paymenku'/,
  'fase provider create wajib bergantung pada payment gateway canonical')

for (const [name, source] of [
  ['PaymenkuService', paymenku],
  ['PaymenkuClient', client],
  ['VerifyPaymenkuWebhook', middleware],
]) {
  assert.match(source, /PaymenkuFeature/, `${name} wajib memakai feature gate backend`)
}
assert.ok(
  middleware.indexOf('PaymenkuFeature') < middleware.indexOf('byEndpointKey'),
  'webhook OFF wajib ditolak sebelum credential dicari',
)
assert.match(paymenku, /'disabled'\s*=>\s*true/,
  'scheduler rekonsiliasi wajib no-op saat Paymenku OFF')

assert.match(controller, /function status/,
  'backend wajib menyediakan status feature flag tanpa memanggil provider')
assert.match(routes, /payment-gateway\/status/,
  'route status feature flag wajib tersedia')
assert.match(events, /getPaymenkuStatusWithApiEvent/,
  'thin proxy Next wajib membaca status authoritative dari Laravel')
assert.match(statusRoute, /getPaymenkuStatusWithApiEvent/,
  'route status Next wajib menjadi thin proxy Laravel')
assert.match(eventForm, /paymenkuEnabled/,
  'form event wajib menyembunyikan pilihan Paymenku saat OFF')
assert.match(eventForm, /paymentMethod: 'manual'/,
  'transfer manual wajib tetap menjadi default')
assert.match(eventForm, /value: 'manual'/,
  'pilihan transfer manual wajib tetap tersedia')
assert.match(legacyWebhookRoute, /status:\s*410/,
  'endpoint webhook Next.js wajib mati agar callback langsung ke Laravel')
assert.doesNotMatch(legacyWebhookRoute, /fetch\s*\(/,
  'Next.js tidak boleh meneruskan callback Paymenku')
assert.match(readme, /api-event\/v1\/paymenku\/webhook\/\{endpointKey\}/,
  'dokumentasi callback wajib menunjuk langsung ke Laravel')

assert.match(envExample, /^PAYMENKU_ENABLED=false$/m,
  '.env.example wajib mematikan Paymenku secara default')
const candidateFlags = candidate.match(/PAYMENKU_ENABLED:\s*\$\{PAYMENKU_ENABLED:-false\}/g) ?? []
assert.equal(candidateFlags.length, 2,
  'API dan scheduler candidate wajib memakai flag default OFF yang sama')
assert.doesNotMatch(candidate, /PAYMENKU_API_BASE_URL:\s*\$\{PAYMENKU_API_BASE_URL:\?/,
  'candidate manual-only tidak boleh mewajibkan URL provider saat Paymenku OFF')
assert.doesNotMatch(candidate, /PAYMENT_CREDENTIAL_ENCRYPTION_KEY:\s*\$\{PAYMENT_CREDENTIAL_ENCRYPTION_KEY:\?/,
  'candidate manual-only tidak boleh mewajibkan encryption key provider saat Paymenku OFF')

console.log('Paymenku disabled-by-default contract: PASS')
