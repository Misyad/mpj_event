import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const read = (path) => readFileSync(join(root, path), 'utf8')

const attendance = read('api-event/app/Modules/Event/Services/AttendanceService.php')
const payment = read('api-event/app/Modules/Event/Services/PaymentService.php')
const routes = read('api-event/routes/api_event.php')
const migration = read('api-event/database/migrations/2026_11_04_000004_canonicalize_identity_finance_and_rbac.php')

// Cancel wajib atomic, mengunci participant + event, idempoten, lalu menghitung
// ulang kapasitas aktif dan membuka kembali event yang sebelumnya full.
for (const token of [
  'DB::transaction',
  "EventParticipant::whereKey($participantId)",
  'lockForUpdate()',
  "Event::whereKey($participant->event_id)",
  "attendance_status === 'Cancelled'",
  "where('attendance_status', '!=', 'Cancelled')",
  "'current_participants'",
  "'status_pendaftaran'",
]) {
  assert.ok(attendance.includes(token), `cancel invariant hilang: ${token}`)
}

// Cancel adalah keputusan verifikasi, bukan edit profil biasa.
assert.match(routes, /participants\/{participantId}\/cancel[^\n]+participants\.verify/)

// Approval dilarang untuk peserta cancelled, memakai actor DB-fresh hasil middleware,
// mengisi attribution, dan membuat tepat satu ledger income per payment.
for (const token of [
  "attendance_status === 'Cancelled'",
  "request()->attributes->get('event.actor')",
  "'verified_by' => $actor['sub']",
  'FinanceTransaction::updateOrCreate',
  "['payment_id' => $payment->id]",
  "'source' => 'payment'",
  "'type' => 'income'",
  "'status' => 'posted'",
]) {
  assert.ok(payment.includes(token), `payment invariant hilang: ${token}`)
}
assert.match(migration, /unique\(\['payment_id'\]\)/)

// Detail payment harus tersedia melalui query yang tetap terkena regional scope.
assert.match(routes, /Route::get\('\/payment\/\{paymentId\}'[^\n]+participants\.read/)
assert.ok(payment.includes('public function detail(string $paymentId)'), 'service detail payment belum ada')
assert.ok(payment.includes("Payment::with(['participant.event'"), 'detail payment tidak memuat relasi scoped')

console.log('participant/payment invariants contract: PASS')
