import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { createAdminParticipantWithApiEvent, getAdminParticipantsFromApiEvent } from '@/lib/api-event/events'
import { recordAdminActivity, requireAdminPermission } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  try {
    await requireAdminPermission(request, 'participants.read', { regionalScopedApi: true })
    const participants = await getAdminParticipantsFromApiEvent()

    return NextResponse.json({ ok: true, data: participants })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal memuat peserta'
    const status = error instanceof ApiEventError ? error.status : message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 400
    return NextResponse.json({ ok: false, error: message }, { status })
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAdminPermission(request, 'participants.create', { regionalScopedApi: true })
    const payload = await request.json()
    const eventId = String(payload.event_id || payload.eventId || '')
    if (!eventId) throw new Error('Event wajib dipilih')

    const participant = await createAdminParticipantWithApiEvent(eventId, payload)

    await recordAdminActivity(actor, request, {
      action: 'admin_participant.created',
      entityType: 'participant',
      entityId: participant.id,
      metadata: { eventId, registrationPath: participant.registration_path },
    })

    return NextResponse.json({ ok: true, data: participant }, { status: 201 })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal input peserta'
    const status = error instanceof ApiEventError ? error.status : message === 'Unauthorized' ? 401 : message === 'Forbidden' || message.includes('Regional') ? 403 : 400
    return NextResponse.json({ ok: false, error: message }, { status })
  }
}
