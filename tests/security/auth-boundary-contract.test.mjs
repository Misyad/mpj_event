import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const root = new URL('../../', import.meta.url)

async function source(path) {
  return readFile(new URL(path, root), 'utf8')
}

function assertBefore(text, guard, sideEffect, label) {
  const guardIndex = text.indexOf(guard)
  const sideEffectIndex = text.indexOf(sideEffect)
  assert.notEqual(guardIndex, -1, `${label}: guard tidak ditemukan`)
  assert.notEqual(sideEffectIndex, -1, `${label}: side effect tidak ditemukan`)
  assert.ok(guardIndex < sideEffectIndex, `${label}: guard harus berjalan sebelum ${sideEffect}`)
}

for (const path of [
  'app/api/auth/login/route.ts',
  'app/api/auth/user-register/route.ts',
  'app/api/auth/user-register/request-otp/route.ts',
  'app/api/auth/user-register/verify-otp/route.ts',
]) {
  const text = await source(path)
  assertBefore(text, 'assertSameOriginMutation(request)', 'request.', path)
}

const publicProfile = await source('app/api/public/me/route.ts')
assertBefore(publicProfile, 'requirePublicUserMutation(request)', 'request.json()', 'public profile mutation')

const eventRegistration = await source('app/api/events/[id]/register/route.ts')
assertBefore(eventRegistration, 'getOptionalPublicMutationSession(request)', 'request.json()', 'event registration mutation')

const directRegistration = await source('app/api/auth/user-register/route.ts')
assertBefore(directRegistration, 'isUserRegistrationOtpEnabled()', 'createPublicUserAccount(', 'direct registration OTP gate')

const otpImplementation = await source('lib/server/public-user-registration.ts')
assert.match(otpImplementation, /randomInt\s*\(/, 'OTP harus menggunakan CSPRNG')
assert.doesNotMatch(otpImplementation, /Math\.random\s*\(/, 'OTP tidak boleh memakai Math.random')
assert.doesNotMatch(otpImplementation, /Code:\s*\$\{otpCode\}/, 'OTP tidak boleh dicetak ke log')

for (const path of [
  'app/api/debug/users/route.ts',
  'app/api/debug/users/seed-test/route.ts',
]) {
  const text = await source(path)
  assert.doesNotMatch(text, /NODE_ENV/, `${path}: route debug harus fail-closed di semua environment`)
  assert.match(text, /status:\s*404/, `${path}: route debug harus 404`)
}

for (const [path, role, loginPath] of [
  ['app/admin-pusat/layout.tsx', 'superAdmin', '/auth/super-admin-login'],
  ['app/super-admin/layout.tsx', 'superAdmin', '/auth/super-admin-login'],
  ['app/regional/layout.tsx', 'regionalAdmin', '/auth/regional-admin-login'],
]) {
  const text = await source(path)
  assert.doesNotMatch(text, /^['"]use client['"]/, `${path}: gate layout harus server-side`)
  assert.match(text, new RegExp(`getCurrentAdminSession\\(AUTH_ROLES\\.${role}\\)`), `${path}: sesi harus dibaca ulang dari DB`)
  assert.match(text, /if \(!session(?:\?\.regionalId)?\) redirect\(/, `${path}: sesi invalid harus fail-closed`)
  assert.match(text, new RegExp(loginPath.replaceAll('/', '\\/')), `${path}: redirect login salah`)
}

console.log('auth boundary contract tests passed')
