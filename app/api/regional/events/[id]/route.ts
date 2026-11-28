import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { getAdminEventFromApiEvent, updateAdminEventWithApiEvent } from '@/lib/api-event/events'
import { normalizeEventStatus } from '@/lib/event-status'
import { recordAdminActivity, requireAdminPermission, requireRegionalScope } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

function regionalError(error: unknown) {
  const message = error instanceof Error ? error.message : 'Gagal memproses event regional'
  const status = error instanceof ApiEventError
    ? error.status
    : message === 'Unauthorized'
      ? 401
      : message === 'Forbidden' || message.includes('Regional')
        ? 403
        : 400
  return NextResponse.json({ ok: false, error: message }, { status })
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  const { id } = await context.params

  try {
    const session = await requireAdminPermission(request, 'events.update', { regionalScopedApi: true })
    const regionalId = requireRegionalScope(session, null)
    const event = await getAdminEventFromApiEvent(id)
    if (event.scope !== 'regional' || event.regionId !== regionalId) throw new Error('Regional scope tidak valid')
    if (!['draft', 'rejected'].includes(normalizeEventStatus(event.status))) {
      throw new Error('Event hanya bisa diedit saat Draft atau Ditolak')
    }

    const updated = await updateAdminEventWithApiEvent(id, await request.json())
    await recordAdminActivity(session, request, {
      action: 'regional_event.updated',
      entityType: 'event',
      entityId: updated.id,
      metadata: { title: updated.title, regionalId },
    })
    return NextResponse.json({ ok: true, data: updated })
  } catch (error) {
    return regionalError(error)
  }
}
