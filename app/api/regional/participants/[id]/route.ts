import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { updateAdminParticipantWithApiEvent } from '@/lib/api-event/events'
import { recordAdminActivity, requireAdminPermission, requireRegionalScope } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

export async function PATCH(request: NextRequest, context: RouteContext) {
  const { id } = await context.params

  try {
    const session = await requireAdminPermission(request, 'participants.update', { regionalScopedApi: true })
    const regionalId = requireRegionalScope(session, null)
    const data = await updateAdminParticipantWithApiEvent(id, await request.json())
    await recordAdminActivity(session, request, {
      action: 'regional_participant.updated',
      entityType: 'participant',
      entityId: data.id,
      metadata: { eventId: data.event_id, regionalId },
    })
    return NextResponse.json({ ok: true, data })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal mengubah peserta'
    const status = error instanceof ApiEventError ? error.status : message === 'Unauthorized' ? 401 : message === 'Forbidden' || message.includes('Regional') ? 403 : 400
    return NextResponse.json({ ok: false, error: message }, { status })
  }
}
