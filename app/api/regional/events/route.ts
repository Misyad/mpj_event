import { NextRequest, NextResponse } from 'next/server'
import { createAdminEventWithApiEvent, getAdminEventsFromApiEvent } from '@/lib/api-event/events'
import { ApiEventError } from '@/lib/api-event/client'
import { recordAdminActivity, requireAdminPermission, requireRegionalScope } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function regionalError(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : fallback
  const status = error instanceof ApiEventError
    ? error.status
    : message === 'Unauthorized'
      ? 401
      : message === 'Forbidden' || message.includes('Regional')
        ? 403
        : 400
  return NextResponse.json({ ok: false, error: message }, { status })
}

export async function GET(request: NextRequest) {
  try {
    const session = await requireAdminPermission(request, 'events.read', { regionalScopedApi: true })
    const regionalId = requireRegionalScope(session, request.nextUrl.searchParams.get('regional_id'))
    const events = await getAdminEventsFromApiEvent()
    return NextResponse.json({
      ok: true,
      data: regionalId ? events.filter((event) => event.scope === 'regional' && event.regionId === regionalId) : events,
    })
  } catch (error) {
    return regionalError(error, 'Gagal memuat event regional')
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await requireAdminPermission(request, 'events.create', { regionalScopedApi: true })
    const regionalId = requireRegionalScope(session, null)
    const payload = await request.json()
    const event = await createAdminEventWithApiEvent(payload)
    if (event.scope !== 'regional' || event.regionId !== regionalId) {
      throw new Error('Regional scope tidak valid')
    }
    await recordAdminActivity(session, request, {
      action: 'regional_event.created',
      entityType: 'event',
      entityId: event.id,
      metadata: { title: event.title, regionalId },
    })
    return NextResponse.json({ ok: true, data: event }, { status: 201 })
  } catch (error) {
    return regionalError(error, 'Gagal membuat event regional')
  }
}
