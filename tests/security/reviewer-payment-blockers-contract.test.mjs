import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..', '..')
const read = (path) => readFileSync(join(root, path), 'utf8')

const publicHome = read('app/(public)/page.tsx')
const slugRoute = read('app/(public)/register/[slug]/page.tsx')
const legacyApi = read('lib/event-api.ts')
const dummyData = read('lib/dummy.ts')
const adminClient = read('components/events/EventManagementClient.tsx')
const adminRegional = read('components/rbac/AdminRegionalTable.tsx')
const rbacServer = read('lib/server/rbac.ts')
const publicUserRegistration = read('lib/server/public-user-registration.ts')

assert.doesNotMatch(dummyData, /account_number\s*:/,
  'fixture yang masuk bundle runtime tidak boleh membawa nomor rekening palsu')

assert.match(publicHome, /getEventsFromApiEvent/,
  'home publik wajib mengambil event dari Laravel api-event canonical')
assert.doesNotMatch(publicHome, /dummyEvents|getEventsFromDb/,
  'home publik dilarang fallback ke dummy atau legacy DB')
assert.match(publicHome, /eventsUnavailable\s*=\s*true/,
  'kegagalan API publik wajib dibedakan dari daftar event kosong')
assert.match(publicHome, /role="alert"/,
  'kegagalan sumber canonical wajib diumumkan secara aksesibel')

assert.match(slugRoute, /getEventsFromApiEvent/,
  'route slug wajib menyelesaikan event melalui Laravel api-event canonical')
assert.doesNotMatch(slugRoute, /getEventFromDb|getEventById|@\/lib\/dummy/,
  'route slug dilarang fallback ke legacy DB atau dummy event')
assert.match(slugRoute, /event\.slug\s*===\s*slug/,
  'route slug wajib mencocokkan slug canonical dari API')

assert.doesNotMatch(legacyApi, /import\s+\{\s*dummyEvents\s*\}/,
  'adapter runtime dilarang mengimpor dummy event')
assert.doesNotMatch(legacyApi, /return\s+dummyEvents/,
  'adapter runtime dilarang mengembalikan dummy event saat API gagal')

assert.match(adminClient, /paymentMethod:\s*EventPaymentMethod/,
  'form edit wajib membawa metode pembayaran sebagai state eksplisit')
assert.match(adminClient, /paymentMethod:\s*event\.payment_method\s*\?\?\s*event\.paymentMethod\s*\?\?\s*'manual'/,
  'form edit wajib memuat metode pembayaran event yang tersimpan')
assert.match(adminClient, /const paymentMethod\s*=\s*form\.isPaid\s*\?\s*form\.paymentMethod\s*:\s*'manual'/,
  'payload wajib mempertahankan gateway untuk event berbayar dan menormalkan event gratis ke manual')
assert.match(adminClient, /payment_method:\s*paymentMethod/,
  'payload snake_case wajib memakai metode dari form')
assert.match(adminClient, /paymentMethod,/,
  'payload camelCase wajib memakai metode dari form')
assert.match(adminClient, /bank_account:\s*paymentMethod\s*===\s*'manual'\s*\?/,
  'rekening hanya boleh dikirim untuk pilihan manual eksplisit')
assert.match(adminClient, /gateway_provider:\s*paymentMethod\s*===\s*'gateway'\s*\?\s*'paymenku'\s*:\s*null/,
  'payload gateway wajib mempertahankan provider Paymenku')
assert.match(adminClient, /gateway_config:\s*paymentMethod\s*===\s*'gateway'\s*\?/,
  'payload gateway wajib mempertahankan konfigurasi channel')
assert.match(adminClient, /channel_code:\s*form\.paymenkuChannelCode/,
  'payload gateway wajib membawa channel code tersimpan')
assert.match(adminClient, /value=\{form\.paymentMethod\}/,
  'admin wajib memiliki kontrol eksplisit untuk memilih metode pembayaran')
assert.match(adminClient, /value=\{form\.paymentMethod\}/,
  'kontrol editor wajib menampilkan metode yang sedang tersimpan')

assert.doesNotMatch(adminRegional, /Admin123!/,
  'form admin regional tidak boleh memiliki password default prediktabel')
assert.match(adminRegional, /password:\s*''/,
  'state password admin regional wajib mulai dan reset kosong')
assert.match(adminRegional, /type="password"/,
  'password admin regional wajib diminta secara eksplisit melalui input password')
assert.match(adminRegional, /value=\{form\.password\}/,
  'input password wajib terikat ke state yang dikirim')

assert.doesNotMatch(rbacServer, /password:\s*['"]Admin123!/,
  'demo seed tidak boleh memakai password literal prediktabel')
assert.match(rbacServer, /const password = payload\.password\?\.trim\(\) \?\? ''/,
  'backend pembuatan admin wajib menormalisasi password eksplisit')
assert.match(rbacServer, /password\.length\s*<\s*12/,
  'backend pembuatan admin wajib menolak password kurang dari 12 karakter')
assert.match(rbacServer, /MPJ_DEMO_SEED_PASSWORD/,
  'demo seed wajib membaca secret dari environment')
assert.match(rbacServer, /demoSeedPassword\.length\s*<\s*12/,
  'demo seed wajib menolak env secret yang terlalu lemah')

assert.doesNotMatch(publicUserRegistration, /seedTestPublicUser|test@mpjevent\.com|password:\s*['"]12345678/,
  'helper seed test yang tidak dapat dipanggil wajib dihapus dari runtime source')

console.log('Reviewer payment blockers contract: PASS')
