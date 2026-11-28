import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const root = new URL('../../', import.meta.url)
const source = async (path) => readFile(new URL(path, root), 'utf8')

const routeFiles = [
  'app/api/regional/events/route.ts',
  'app/api/regional/events/[id]/route.ts',
  'app/api/regional/events/[id]/submit/route.ts',
  'app/api/regional/events/[id]/archive/route.ts',
  'app/api/regional/participants/route.ts',
  'app/api/regional/participants/[id]/route.ts',
  'app/api/regional/participants/[id]/cancel/route.ts',
  'app/api/regional/participants/import/route.ts',
  'app/api/regional/participants/export/route.ts',
]

for (const file of routeFiles) {
  const text = await source(file)
  assert.doesNotMatch(text, /@\/lib\/server\/events/, `${file} still imports legacy event DB`)
  assert.match(text, /@\/lib\/api-event\//, `${file} does not use Laravel api-event adapter`)
}

const page = await source('app/regional/events/page.tsx')
assert.doesNotMatch(page, /@\/lib\/server\/events/)
assert.match(page, /getAdminEventsFromApiEvent/)

const service = await source('api-event/app/Modules/Event/Services/EventService.php')
assert.match(service, /Event regional hanya bisa diedit saat Draft atau Ditolak/)
assert.match(service, /Event regional hanya bisa diajukan dari Draft atau Ditolak/)
assert.match(service, /Event yang sudah published tidak bisa diarsipkan oleh regional/)

console.log('regional bridge contract tests passed')
