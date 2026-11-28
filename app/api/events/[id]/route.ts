import { NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { getEventFromApiEvent } from '@/lib/api-event/events'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = {
  params: Promise<{ id: string }>
}

export async function GET(_request: Request, context: RouteContext) {
  const { id } = await context.params

  try {
    const event = await getEventFromApiEvent(id)
    if (!event) {
      return NextResponse.json({ ok: false, error: 'Event tidak ditemukan' }, { status: 404 })
    }
    return NextResponse.json({ ok: true, data: event })
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : 'Gagal memuat event' },
      { status: error instanceof ApiEventError ? error.status : 500 },
    )
  }
}
