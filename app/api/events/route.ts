import { NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { getEventsFromApiEvent } from '@/lib/api-event/events'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const events = await getEventsFromApiEvent()
    return NextResponse.json({ ok: true, data: events })
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : 'Failed to load events',
      },
      { status: error instanceof ApiEventError ? error.status : 500 },
    )
  }
}
