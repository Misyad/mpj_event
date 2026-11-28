import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const root = new URL('../../', import.meta.url)
const service = readFileSync(new URL('api-event/app/Modules/Event/Services/EventService.php', root), 'utf8')

assert.match(
  service,
  /\$isRegionalActor\s*=\s*\(\$actor\['role'\]\s*\?\?\s*null\)\s*===\s*'regional-admin'/,
  'EventService must derive regional actor from the verified request actor',
)
assert.match(
  service,
  /\$data\['status'\]\s*=\s*\$isRegionalActor\s*\?\s*'DRAFT'\s*:/,
  'regional create must force DRAFT regardless of the client payload',
)
assert.match(
  service,
  /\$event->scope\s*=\s*\$isRegionalActor\s*\?\s*'regional'\s*:\s*'pusat'/,
  'event scope must be derived from the verified actor',
)
assert.match(
  service,
  /\$event->region_id\s*=\s*\$isRegionalActor\s*\?\s*\$actor\['region_id'\]\s*:\s*null/,
  'event region must be derived from the verified actor',
)

console.log('regional create policy contract passed')
