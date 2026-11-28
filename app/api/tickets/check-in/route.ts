import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { checkInAttendanceWithApiEvent } from '@/lib/api-event/attendance'
import { requireAdminPermission } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  try {
    await requireAdminPermission(request, 'participants.verify')
    const payload = await request.json()
    const ticketCode = String(payload.ticketCode || payload.qr_token || payload.token || '').trim()

    if (!ticketCode) {
      return NextResponse.json({ ok: false, error: 'Ticket code is required' }, { status: 400 })
    }

    const result = await checkInAttendanceWithApiEvent({ qrToken: ticketCode })
    return NextResponse.json({
      ok: result.success,
      data: result.participant,
      message: result.message,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'QR tidak valid'
    const status = error instanceof ApiEventError
      ? error.status
      : message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 400
    return NextResponse.json({ ok: false, error: message }, { status })
  }
}
