import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import {
  createAdminParticipantWithApiEvent,
  getAdminEventParticipantsFromApiEvent,
  getAdminEventsFromApiEvent,
} from '@/lib/api-event/events'
import { recordAdminActivity, requireAdminPermission, requireRegionalScope } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function regionalError(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : fallback
  const status = error instanceof ApiEventError ? error.status : message === 'Unauthorized' ? 401 : message === 'Forbidden' || message.includes('Regional') ? 403 : 400
  return NextResponse.json({ ok: false, error: message }, { status })
}

async function regionalEvents(regionalId: string) {
  return (await getAdminEventsFromApiEvent())
    .filter((event) => event.scope === 'regional' && event.regionId === regionalId)
}

export async function GET(request: NextRequest) {
  try {
    const session = await requireAdminPermission(request, 'participants.read', { regionalScopedApi: true })
    const regionalId = requireRegionalScope(session, request.nextUrl.searchParams.get('regional_id'))
    if (!regionalId) throw new Error('regional_id wajib diisi')
    const events = await regionalEvents(regionalId)
    const participants = (await Promise.all(events.map((event) => getAdminEventParticipantsFromApiEvent(event.id)))).flat()
    const titleById = new Map(events.map((event) => [event.id, event.title]))
    return NextResponse.json({
      ok: true,
      data: participants.map((participant) => ({
        ...participant,
        event: { id: participant.event_id, title: titleById.get(participant.event_id) ?? '' },
      })),
    })
  } catch (error) {
    return regionalError(error, 'Gagal memuat peserta regional')
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await requireAdminPermission(request, 'participants.create', { regionalScopedApi: true })
    const regionalId = requireRegionalScope(session, null)
    if (!regionalId) throw new Error('regional_id wajib diisi')
    const payload = await request.json()
    const eventId = String(payload.event_id || payload.eventId || '')
    if (!eventId) throw new Error('Event wajib dipilih')
    const event = (await regionalEvents(regionalId)).find((item) => item.id === eventId)
    if (!event) throw new Error('Regional scope tidak valid')

    const participant = await createAdminParticipantWithApiEvent(eventId, payload)
    await recordAdminActivity(session, request, {
      action: 'regional_participant.created',
      entityType: 'participant',
      entityId: participant.id,
      metadata: { eventId, regionalId, registrationPath: participant.registration_path },
    })
    return NextResponse.json({ ok: true, data: participant }, { status: 201 })
  } catch (error) {
    return regionalError(error, 'Gagal input peserta regional')
  }
}
