import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const root = new URL('../../', import.meta.url)
const source = (path) => readFile(new URL(path, root), 'utf8')

const collection = await source('app/api/admin/events/route.ts')
const detail = await source('app/api/admin/events/[id]/route.ts')
const apiEvents = await source('lib/api-event/events.ts')

for (const [name, text] of [['collection', collection], ['detail', detail]]) {
  assert.doesNotMatch(text, /@\/lib\/server\/events/, `${name} must not access the legacy event store`)
  assert.match(text, /regionalScopedApi:\s*true/, `${name} must require a regional-capable session`)
}

assert.match(collection, /getAdminEventsFromApiEvent\(/)
assert.match(collection, /createAdminEventWithApiEvent\(/)
assert.ok(collection.indexOf("requireAdminPermission(request, 'events.create'") < collection.indexOf('request.json()'))
assert.ok(collection.indexOf('request.json()') < collection.indexOf('createAdminEventWithApiEvent('))

assert.match(detail, /getAdminEventFromApiEvent\(/)
assert.match(detail, /getAdminEventParticipantsFromApiEvent\(/)
assert.match(detail, /changeAdminEventStatusWithApiEvent\([^\n]*approvalReason/)
assert.match(detail, /updateAdminEventWithApiEvent\(/)
assert.ok(detail.indexOf("requireAdminPermission(request, 'events.update'") < detail.indexOf('request.json()'))
assert.ok(detail.indexOf("requireAdminPermission(request, 'events.delete'") < detail.indexOf("status: 409"))
assert.doesNotMatch(detail, /archiveEventInDb|deleteAdminEventWithApiEvent/)

assert.match(apiEvents, /body: JSON\.stringify\(\{ status: laravelStatus, reason/)

console.log('admin event Laravel boundary contract tests passed')
