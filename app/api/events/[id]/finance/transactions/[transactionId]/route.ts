import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { saveEventFinanceTransactionWithApiEvent } from '@/lib/api-event/events'
import { requireAdminPermission } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string; transactionId: string }> }

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    await requireAdminPermission(request, 'finance.manage', { regionalScopedApi: true })
    const { id, transactionId } = await context.params
    const payload = await request.json()
    const data = await saveEventFinanceTransactionWithApiEvent(id, payload, transactionId)
    return NextResponse.json({ ok: true, data })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal mengubah transaksi'
    const status = error instanceof ApiEventError ? error.status : message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500
    return NextResponse.json({ ok: false, error: message }, { status })
  }
}
