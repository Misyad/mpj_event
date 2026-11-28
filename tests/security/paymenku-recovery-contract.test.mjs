import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..', '..')
const read = (path) => readFileSync(join(root, path), 'utf8')

const events = read('lib/api-event/events.ts')
const client = read('lib/api-event/client.ts')
const registerRoute = read('app/api/events/[id]/register/route.ts')
const registration = read('api-event/app/Modules/Event/Services/RegistrationService.php')
const paymenku = read('api-event/app/Modules/Event/Services/PaymenkuService.php')
const paymentState = read('api-event/app/Modules/Event/Services/GatewayPaymentStateService.php')
const consoleRoutes = read('api-event/routes/console.php')

assert.match(events, /gateway_config:\s*normalizeGatewayConfig\(payload\.gateway_config \?\? payload\.gatewayConfig\)/,
  'payload event wajib menormalisasi gateway_config ke bentuk canonical Laravel')
assert.match(events, /channel_code:/, 'gateway_config canonical wajib memuat channel_code')

assert.match(client, /apiEventRequestWithResponse/, 'client wajib dapat mempertahankan HTTP status upstream')
assert.match(events, /upstreamStatus:\s*response\.status/, 'registrasi wajib meneruskan status 201\/202 Laravel')
assert.match(events, /gatewayPending:\s*response\.status === 202/, 'registrasi wajib menandai gateway pending secara eksplisit')
assert.match(registerRoute, /status:\s*result\.upstreamStatus/, 'route Next wajib mempertahankan status registrasi upstream')
assert.match(registerRoute, /gatewayPending:\s*result\.gatewayPending/, 'route Next wajib meneruskan gatewayPending')

const registrationRecovery = `${registration}\n${paymenku}`
assert.match(registrationRecovery, /provider_initiating/, 'registrasi wajib mengklaim provider create secara atomik')
assert.match(registrationRecovery, /provider_pending/, 'kegagalan provider wajib dapat diretry')
assert.match(registrationRecovery, /provider_created/, 'registrasi wajib mencatat provider create selesai')
assert.match(registrationRecovery, /claimGatewayPaymentCreation/, 'replay idempotent wajib memiliki recovery create provider')

assert.match(paymenku, /Respons create Paymenku memiliki reference_id yang tidak cocok/,
  'respons create wajib diverifikasi terhadap reference canonical')
assert.match(paymenku, /Respons create Paymenku memiliki nominal yang tidak cocok/,
  'respons create wajib diverifikasi terhadap nominal canonical')
assert.match(paymenku, /reprocessQuarantinedReceipts/, 'receipt quarantine wajib memiliki jalur recovery')
assert.match(consoleRoutes, /event:reconcile-paymenku/, 'recovery Paymenku wajib tersedia sebagai command terjadwal')
assert.match(consoleRoutes, /Schedule::command\('event:reconcile-paymenku/, 'command recovery wajib dijadwalkan')

assert.match(paymentState, /Nominal pembayaran wajib tersedia untuk status paid/,
  'status paid tanpa nominal authoritative wajib ditolak')
assert.match(paymentState, /parsePaidAt/, 'paid_at provider wajib divalidasi')
assert.match(paymentState, /if \(\$payment->status === 'Paid'\)[\s\S]*return \$participant/,
  'status Paid wajib bersifat monotonic')

console.log('Paymenku recovery contract: PASS')
