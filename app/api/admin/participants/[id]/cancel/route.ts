import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { cancelAdminParticipantWithApiEvent } from '@/lib/api-event/events'
import { recordAdminActivity, requireAdminPermission } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = {
  params: Promise<{ id: string }>
}

export async function POST(request: NextRequest, context: RouteContext) {
  const { id } = await context.params

  try {
    const actor = await requireAdminPermission(request, 'participants.verify', { regionalScopedApi: true })
    const data = await cancelAdminParticipantWithApiEvent(id)

    await recordAdminActivity(actor, request, {
      action: 'admin_participant.cancelled',
      entityType: 'participant',
      entityId: data.id,
      metadata: { eventId: data.event_id },
    })

    return NextResponse.json({ ok: true, data })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal membatalkan peserta'
    const status = error instanceof ApiEventError ? error.status : message === 'Unauthorized' ? 401 : message === 'Forbidden' || message.includes('Regional') ? 403 : 400
    return NextResponse.json({ ok: false, error: message }, { status })
  }
}
