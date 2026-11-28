import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const root = new URL('../../', import.meta.url)
const source = (path) => readFile(new URL(path, root), 'utf8')

function functionBody(text, name, nextName) {
  const start = text.indexOf(`export async function ${name}`)
  assert.notEqual(start, -1, `${name}: function tidak ditemukan`)
  const end = nextName ? text.indexOf(`export async function ${nextName}`, start + 1) : text.length
  assert.notEqual(end, -1, `${name}: batas function tidak ditemukan`)
  return text.slice(start, end)
}

function assertOrder(text, tokens, label) {
  let previous = -1
  for (const token of tokens) {
    const index = text.indexOf(token)
    assert.notEqual(index, -1, `${label}: ${token} tidak ditemukan`)
    assert.ok(index > previous, `${label}: urutan ${token} salah`)
    previous = index
  }
}

const rbac = await source('lib/server/rbac.ts')

assertOrder(
  functionBody(rbac, 'requireAdminPermission', 'requireSuperAdmin'),
  ['getSessionFromRequest(request)', 'assertSameOriginMutation(request)', 'assertSessionCsrf(request, session)', 'hasPermission(session.permissions, permission)'],
  'requireAdminPermission',
)

assertOrder(
  functionBody(rbac, 'requireSuperAdmin', 'requireCurrentAdminPermission'),
  ['getSessionFromRequest(request, AUTH_ROLES.superAdmin)', 'assertSameOriginMutation(request)', 'assertSessionCsrf(request, session)'],
  'requireSuperAdmin',
)

assertOrder(
  functionBody(rbac, 'requireCurrentAdminPermission', 'requireSameOriginServerAction'),
  ['getCurrentAdminSession()', 'requireSameOriginServerAction()', 'assertSessionCsrfCookie(cookieStore, session)', 'hasPermission(session.permissions, permission)'],
  'requireCurrentAdminPermission',
)

const publicMe = await source('app/api/public/me/route.ts')
assertOrder(publicMe, ['requirePublicUserMutation(request)', 'request.json()', 'updatePublicUserProfile(session, payload)'], 'public profile mutation')

const registration = await source('app/api/events/[id]/register/route.ts')
assertOrder(registration, ['getOptionalPublicMutationSession(request)', 'request.json()', 'registerEventWithApiEvent('], 'optional-session registration')

const optionalGate = functionBody(rbac, 'getOptionalPublicMutationSession', 'requirePublicUserMutation')
assertOrder(optionalGate, ['getSessionFromRequest(request, AUTH_ROLES.user)', 'assertSameOriginMutation(request)', 'assertSessionCsrf(request, session)'], 'optional public session gate')
assert.match(optionalGate, /if \(session\) assertSessionCsrf\(request, session\)/)

const requiredGate = functionBody(rbac, 'requirePublicUserMutation', 'requireAdminPermission')
assertOrder(requiredGate, ['getSessionFromRequest(request, AUTH_ROLES.user)', "if (!session) throw new Error('Unauthorized')", 'assertSameOriginMutation(request)', 'assertSessionCsrf(request, session)'], 'required public session gate')

console.log('mutation gate order contract tests passed')
