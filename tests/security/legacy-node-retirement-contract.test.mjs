import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const root = new URL('../../', import.meta.url)
const server = await readFile(new URL('backend/src/server.mjs', root), 'utf8')
const compose = await readFile(new URL('docker-compose.yml', root), 'utf8')

assert.doesNotMatch(server, /from\s+["']\.\/(?:db|schema|repository)\.mjs["']/,
  'retired Node service must not import database or business repositories')
assert.doesNotMatch(server, /ADMIN_API_TOKEN|mpj-event-admin-token|requireAdmin|readJson/,
  'retired Node service must not retain credential defaults or parse business payloads')
assert.doesNotMatch(server, /access-control-allow-origin[^\n]*\*/i,
  'retired Node service must not expose wildcard CORS')
assert.doesNotMatch(server, /listParticipants|checkInParticipant|confirmParticipantFromPayment|getParticipantByToken/,
  'retired Node service must not retain participant, attendance, or payment handlers')
assert.match(server, /const RETIRED_MESSAGE\s*=/)
assert.match(server, /pathname === ["']\/health["']/)
assert.match(server, /status:\s*["']retired["']/)
assert.match(server, /sendJson\(res,\s*410,/,
  'every non-health request must fail closed with HTTP 410')
assert.doesNotMatch(compose, /ADMIN_API_TOKEN:\s*\$\{ADMIN_API_TOKEN:-mpj-event-admin-token\}/,
  'legacy compose must not publish a default admin credential')

console.log('legacy Node retirement contract tests passed')
