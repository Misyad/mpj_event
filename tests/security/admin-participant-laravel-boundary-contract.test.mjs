import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const root = new URL('../../', import.meta.url)
const source = (path) => readFile(new URL(path, root), 'utf8')

const collection = await source('app/api/admin/participants/route.ts')
const detail = await source('app/api/admin/participants/[id]/route.ts')
const cancel = await source('app/api/admin/participants/[id]/cancel/route.ts')
const confirm = await source('app/api/admin/events/[id]/participants/[participantId]/confirm/route.ts')
const apiEvents = await source('lib/api-event/events.ts')
const laravelRoutes = await source('api-event/routes/api_event.php')
const eventController = await source('api-event/app/Modules/Event/Controllers/EventController.php')
const eventService = await source('api-event/app/Modules/Event/Services/EventService.php')

for (const [name, text] of [['collection', collection], ['detail', detail], ['cancel', cancel], ['confirm', confirm]]) {
  assert.doesNotMatch(text, /@\/lib\/server\/events/, `${name} must not access the legacy event store`)
  assert.match(text, /regionalScopedApi:\s*true/, `${name} must explicitly allow regional actors only through the scoped Laravel API`)
}

assert.match(collection, /getAdminParticipantsFromApiEvent\(/)
assert.match(collection, /createAdminParticipantWithApiEvent\(/)
assert.ok(collection.indexOf("requireAdminPermission(request, 'participants.create'") < collection.indexOf('request.json()'))
assert.ok(collection.indexOf('request.json()') < collection.indexOf('createAdminParticipantWithApiEvent('))

assert.match(detail, /updateAdminParticipantWithApiEvent\(/)
assert.ok(detail.indexOf("requireAdminPermission(request, 'participants.update'") < detail.indexOf('request.json()'))

assert.match(cancel, /cancelAdminParticipantWithApiEvent\(/)
assert.match(cancel, /'participants\.verify'/)
assert.doesNotMatch(cancel, /'participants\.update'/)
assert.match(apiEvents, /cancelAdminParticipantWithApiEvent[\s\S]*?admin:\s*'participants\.verify'/)
assert.match(confirm, /approveParticipantPaymentWithApiEvent\(/)
assert.match(confirm, /'participants.verify'/)

assert.match(apiEvents, /const event = asRecord\(participant\.event\)/)
assert.match(apiEvents, /event:\s*event\s*\?\s*normalizeApiEvent\(event\)/)
assert.match(apiEvents, /export async function approveParticipantPaymentWithApiEvent/)
assert.match(apiEvents, /`\/event\/admin\/payments\/\$\{encodeURIComponent\(participantId\)\}\/approve`/)
assert.match(apiEvents, /admin:\s*'participants.verify'/)
assert.match(laravelRoutes, /Route::get\('\/admin\/participants', \[EventController::class, 'allParticipants'\]\)->middleware\('event.permission:participants.read'\)/)
assert.match(eventController, /function allParticipants\(Request \$request\)/)
assert.match(eventService, /function allParticipants\(array \$filters\)/)
assert.match(eventService, /EventParticipant::with\(\['event', 'crew', 'guest', 'payment'\]\)/)

console.log('admin participant Laravel boundary contract tests passed')
