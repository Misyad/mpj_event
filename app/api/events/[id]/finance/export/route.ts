import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { getEventFinanceFromApiEvent } from '@/lib/api-event/events'
import { requireAdminPermission } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }
const csvCell = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    await requireAdminPermission(request, 'finance.read', { regionalScopedApi: true })
    const { id } = await context.params
    const data = await getEventFinanceFromApiEvent(id)
    const header = ['tanggal', 'judul', 'kategori', 'jenis', 'nominal', 'status', 'source', 'paymentId', 'proofUrl']
    const rows = data.transactions.map((item) => [item.transactionDate, item.title, item.categoryName, item.type, item.amount, item.status, item.source, item.paymentId, item.proofUrl])
    const csv = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n')
    return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="keuangan-event-${id}.csv"` } })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal export event'
    const status = error instanceof ApiEventError ? error.status : message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500
    return NextResponse.json({ ok: false, error: message }, { status })
  }
}
