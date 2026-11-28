import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const root = new URL('../../', import.meta.url)
const source = (path) => readFile(new URL(path, root), 'utf8')

const [token, credentials, compose] = await Promise.all([
  source('lib/auth/token.ts'),
  source('api-event/app/Modules/Event/Services/PaymentGatewayCredentialService.php'),
  source('docker-compose.yml'),
])

assert.match(token, /process\.env\.AUTH_TOKEN_SECRET/)
assert.doesNotMatch(token, /process\.env\.ADMIN_API_TOKEN|mpj-event-local-auth-secret/)
assert.match(token, /AUTH_TOKEN_SECRET[^\n]*(?:32|minimum)/i)

assert.match(credentials, /credential_encryption_key/)
assert.match(credentials, /aes-256-gcm/)
assert.doesNotMatch(credentials, /AUTH_TOKEN_SECRET|ADMIN_API_TOKEN/)
assert.match(credentials, /minimum 32 byte/)

await assert.rejects(source('lib/server/payment-gateway-credentials.ts'), { code: 'ENOENT' })
await assert.rejects(source('lib/server/paymenku.ts'), { code: 'ENOENT' })

assert.doesNotMatch(compose, /DB_PASSWORD:\s*\$\{DB_PASSWORD:-/)
assert.match(compose, /DB_PASSWORD:\s*\$\{DB_PASSWORD:\?[^}]+\}/)

console.log('credential boundary contract tests passed')
