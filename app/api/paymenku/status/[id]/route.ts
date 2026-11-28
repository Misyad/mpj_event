import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { reconcilePaymenkuPaymentWithApiEvent } from '@/lib/api-event/events'
import { requireAdminPermission } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    await requireAdminPermission(request, 'participants.verify', { regionalScopedApi: true })
    const { id } = await context.params
    const participant = await reconcilePaymenkuPaymentWithApiEvent(id)
    return NextResponse.json({ ok: true, data: participant })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal sinkronisasi pembayaran'
    const status = error instanceof ApiEventError ? error.status : message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 400
    return NextResponse.json({ ok: false, error: message }, { status })
  }
}
