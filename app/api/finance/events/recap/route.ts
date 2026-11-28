import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { getFinanceRecapFromApiEvent } from '@/lib/api-event/events'
import { requireAdminPermission } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const csvCell = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`

export async function GET(request: NextRequest) {
  try {
    await requireAdminPermission(request, 'finance.read', { regionalScopedApi: true })
    const data = await getFinanceRecapFromApiEvent()
    if (request.nextUrl.searchParams.get('export') === 'csv') {
      const header = ['eventId', 'event', 'scope', 'regionId', 'totalIncome', 'totalExpense', 'balance', 'transactionCount']
      const rows = data.map((item) => [item.eventId, item.eventTitle, item.scope, item.regionId, item.totalIncome, item.totalExpense, item.balance, item.transactionCount])
      const csv = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n')
      return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="rekap-keuangan-event.csv"' } })
    }
    return NextResponse.json({ ok: true, data })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal memuat rekap keuangan'
    const status = error instanceof ApiEventError ? error.status : message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500
    return NextResponse.json({ ok: false, error: message }, { status })
  }
}
