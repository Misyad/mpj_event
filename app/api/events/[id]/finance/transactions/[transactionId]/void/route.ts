import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { voidEventFinanceTransactionWithApiEvent } from '@/lib/api-event/events'
import { requireAdminPermission } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string; transactionId: string }> }

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    await requireAdminPermission(request, 'finance.manage', { regionalScopedApi: true })
    const { id, transactionId } = await context.params
    await voidEventFinanceTransactionWithApiEvent(id, transactionId)
    return NextResponse.json({ ok: true, data: null })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal void transaksi'
    const status = error instanceof ApiEventError ? error.status : message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500
    return NextResponse.json({ ok: false, error: message }, { status })
  }
}
