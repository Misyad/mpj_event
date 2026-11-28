import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { getEventFinanceFromApiEvent, saveEventFinanceTransactionWithApiEvent } from '@/lib/api-event/events'
import { requireAdminPermission } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

function jsonError(error: unknown) {
  const message = error instanceof Error ? error.message : 'Gagal memproses transaksi event'
  const status = error instanceof ApiEventError ? error.status : message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500
  return NextResponse.json({ ok: false, error: message }, { status })
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    await requireAdminPermission(request, 'finance.read', { regionalScopedApi: true })
    const { id } = await context.params
    return NextResponse.json({ ok: true, data: await getEventFinanceFromApiEvent(id) })
  } catch (error) {
    return jsonError(error)
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    await requireAdminPermission(request, 'finance.manage', { regionalScopedApi: true })
    const { id } = await context.params
    const payload = await request.json()
    const data = await saveEventFinanceTransactionWithApiEvent(id, payload)
    return NextResponse.json({ ok: true, data }, { status: 201 })
  } catch (error) {
    return jsonError(error)
  }
}
