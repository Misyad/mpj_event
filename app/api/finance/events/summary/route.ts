import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { getFinanceSummaryFromApiEvent } from '@/lib/api-event/events'
import { requireAdminPermission } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  try {
    await requireAdminPermission(request, 'finance.read', { regionalScopedApi: true })
    return NextResponse.json({ ok: true, data: await getFinanceSummaryFromApiEvent() })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal memuat summary keuangan'
    const status = error instanceof ApiEventError ? error.status : message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500
    return NextResponse.json({ ok: false, error: message }, { status })
  }
}
