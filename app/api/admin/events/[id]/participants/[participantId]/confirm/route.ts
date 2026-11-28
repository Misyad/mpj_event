import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { approveParticipantPaymentWithApiEvent } from '@/lib/api-event/events'
import { requireAdminPermission } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = {
  params: Promise<{ id: string; participantId: string }>
}

function adminError(error: unknown) {
  const message = error instanceof Error ? error.message : 'Gagal confirm peserta'
  const status = error instanceof ApiEventError ? error.status : message === 'Unauthorized' ? 401 : message === 'Forbidden' || message.includes('Regional') || message.includes('scope') ? 403 : 400
  return NextResponse.json({ ok: false, error: message }, { status })
}

export async function POST(request: NextRequest, context: RouteContext) {
  const { id, participantId } = await context.params

  try {
    await requireAdminPermission(request, 'participants.verify', { regionalScopedApi: true })
    const participant = await approveParticipantPaymentWithApiEvent(participantId)
    return NextResponse.json({ ok: true, data: participant })
  } catch (error) {
    return adminError(error)
  }
}
