import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { getTicketFromApiEvent } from '@/lib/api-event/events'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  try {
    const payload = await request.json()
    const ticketCode = String(payload.ticketCode || payload.qr_token || payload.token || '').trim()
    if (!ticketCode) {
      return NextResponse.json({ ok: false, error: 'Ticket code is required' }, { status: 400 })
    }

    const { participant, event } = await getTicketFromApiEvent(ticketCode)
    return NextResponse.json({ ok: true, data: participant, event })
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : 'Invalid ticket request' },
      { status: error instanceof ApiEventError ? error.status : 400 },
    )
  }
}
