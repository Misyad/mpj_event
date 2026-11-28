import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const read = (path) => readFileSync(join(root, path), 'utf8')

const routes = read('api-event/routes/api_event.php')
const migration = read('api-event/database/migrations/2026_11_04_000005_add_paymenku_gateway_boundary.php')
const service = read('api-event/app/Modules/Event/Services/PaymenkuService.php')
const controller = read('api-event/app/Modules/Event/Controllers/PaymentGatewayController.php')
const webhookController = read('api-event/app/Modules/Event/Controllers/PaymenkuWebhookController.php')
const webhookMiddleware = read('api-event/app/Modules/Event/Middleware/VerifyPaymenkuWebhook.php')
const paymentState = read('api-event/app/Modules/Event/Services/GatewayPaymentStateService.php')
const registration = read('api-event/app/Modules/Event/Services/RegistrationService.php')
const paymentResource = read('api-event/app/Modules/Event/Resources/PaymentResource.php')
const readiness = read('api-event/bootstrap/app.php')
const candidate = read('compose.candidate.yml')
const apiEvents = read('lib/api-event/events.ts')

for (const token of [
  "Schema::create('payment_gateway_credentials'",
  "Schema::create('paymenku_webhook_receipts'",
  "Schema::table('payments'",
  'external_ref',
  'checkout_url',
  'payment_info',
  'provider_amount',
  "unique(['external_ref']",
  "unique(['provider_event_key']",
]) {
  assert.ok(migration.includes(token), `schema Paymenku hilang: ${token}`)
}

for (const table of ['payment_gateway_credentials', 'paymenku_webhook_receipts']) {
  assert.match(readiness, new RegExp(`['\"]${table}['\"]`), `readiness belum mengecek ${table}`)
}

assert.match(routes, /payment-gateway\/channels[^\n]+events\.create/)
assert.match(routes, /payment-gateway\/credentials[^\n]+payment-gateway\.read/)
assert.match(routes, /payment-gateway\/credentials[^\n]+payment-gateway\.manage/)
assert.match(routes, /payment-gateway\/\{paymentId\}\/status/)
assert.match(routes, /paymenku\/webhook/)

for (const token of [
  "$request->getContent()",
  "header('X-PaymenKu-Signature'",
  "header('X-PaymenKu-Timestamp'",
  'hash_hmac',
  'hash_equals',
  "'payment.status_updated'",
  'lockForUpdate()',
  'provider_event_key',
  'insertOrIgnore',
  'provider_amount',
  'updateOrCreate(',
]) {
  assert.ok(
    [service, controller, webhookController, webhookMiddleware, paymentState].some((source) => source.includes(token)),
    `invariant Paymenku hilang: ${token}`,
  )
}
assert.ok(
  webhookMiddleware.indexOf('$request->getContent()') < webhookMiddleware.indexOf('hash_hmac'),
  'signature webhook wajib dihitung dari raw body',
)
assert.ok(
  webhookController.indexOf("attributes->get('paymenku.raw_body'") < webhookController.indexOf('json_decode'),
  'webhook wajib memakai raw body tervalidasi sebelum parsing JSON domain',
)
assert.match(registration, /PaymenkuService/)
assert.match(registration, /createForPayment/)
assert.match(paymentResource, /checkout_url/)
assert.match(paymentResource, /payment_info/)

for (const path of [
  'app/api/paymenku/channels/route.ts',
  'app/api/paymenku/status/[id]/route.ts',
  'app/api/finance/payment-gateway/route.ts',
  'app/api/super-admin/payment-gateways/route.ts',
]) {
  const text = read(path)
  assert.doesNotMatch(text, /@\/lib\/server\/paymenku/, `${path}: direct Paymenku client Next dilarang`)
  assert.doesNotMatch(text, /@\/lib\/server\/payment-gateway-credentials/, `${path}: credential store Next dilarang`)
  assert.match(text, /@\/lib\/api-event\//, `${path}: wajib memakai Laravel api-event`)
}

for (const token of ['getPaymenkuChannelsWithApiEvent', 'getPaymentGatewayCredentialWithApiEvent', 'savePaymentGatewayCredentialWithApiEvent']) {
  assert.match(apiEvents, new RegExp(token))
}
assert.match(candidate, /api:[\s\S]*PAYMENKU_API_BASE_URL/)
assert.match(candidate, /api:[\s\S]*PAYMENT_CREDENTIAL_ENCRYPTION_KEY/)

console.log('Paymenku Laravel boundary contract: PASS')
