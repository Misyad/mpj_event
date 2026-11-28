import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { createAdminEventWithApiEvent, getAdminEventsFromApiEvent } from '@/lib/api-event/events'
import { requireAdminPermission } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function adminError(error: unknown) {
  return NextResponse.json(
    { ok: false, error: error instanceof Error ? error.message : 'Gagal memproses event' },
    { status: error instanceof ApiEventError ? error.status : 500 },
  )
}

export async function GET(request: NextRequest) {
  try {
    await requireAdminPermission(request, 'events.read', { regionalScopedApi: true })
    const events = await getAdminEventsFromApiEvent()
    return NextResponse.json({ ok: true, data: events })
  } catch (error) {
    return adminError(error)
  }
}

export async function POST(request: NextRequest) {
  try {
    await requireAdminPermission(request, 'events.create', { regionalScopedApi: true })
    const payload = await request.json()
    const event = await createAdminEventWithApiEvent(payload)
    return NextResponse.json({ ok: true, data: event }, { status: 201 })
  } catch (error) {
    return adminError(error)
  }
}
