import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { closeAdminEventRegistrationWithApiEvent, getAdminEventFromApiEvent } from '@/lib/api-event/events'
import { isPublishedStatus } from '@/lib/event-status'
import { recordAdminActivity, requireAdminPermission, requireRegionalScope } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

export async function POST(request: NextRequest, context: RouteContext) {
  const { id } = await context.params

  try {
    const session = await requireAdminPermission(request, 'events.update', { regionalScopedApi: true })
    const regionalId = requireRegionalScope(session, null)
    const event = await getAdminEventFromApiEvent(id)
    if (event.scope !== 'regional' || event.regionId !== regionalId) throw new Error('Regional scope tidak valid')
    if (isPublishedStatus(event.status)) throw new Error('Event yang sudah published tidak bisa diarsipkan oleh regional')

    const updated = await closeAdminEventRegistrationWithApiEvent(id)
    await recordAdminActivity(session, request, {
      action: 'regional_event.archived',
      entityType: 'event',
      entityId: event.id,
      metadata: { title: event.title, previousStatus: event.status, nextStatus: 'registration_closed', regionalId },
    })
    return NextResponse.json({ ok: true, data: updated })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal mengarsipkan event'
    const status = error instanceof ApiEventError ? error.status : message === 'Unauthorized' ? 401 : message === 'Forbidden' || message.includes('Regional') ? 403 : 400
    return NextResponse.json({ ok: false, error: message }, { status })
  }
}
