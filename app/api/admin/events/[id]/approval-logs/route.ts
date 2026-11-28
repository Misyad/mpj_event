import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { getAdminEventFromApiEvent } from '@/lib/api-event/events'
import { getEntityActivityLogs, requireAdminPermission } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    await requireAdminPermission(request, 'events.read', { regionalScopedApi: true })
    const { id } = await context.params
    const event = await getAdminEventFromApiEvent(id)
    const data = await getEntityActivityLogs('event', event.id, [
      'event.approval_approved',
      'event.approval_rejected',
    ])
    return NextResponse.json({ ok: true, data })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal memuat riwayat approval'
    const status = error instanceof ApiEventError ? error.status : message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 400
    return NextResponse.json({ ok: false, error: message }, { status })
  }
}
