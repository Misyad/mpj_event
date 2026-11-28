import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { getEventFinanceFromApiEvent } from '@/lib/api-event/events'
import { requireAdminPermission } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    await requireAdminPermission(request, 'finance.read', { regionalScopedApi: true })
    const { id } = await context.params
    const data = await getEventFinanceFromApiEvent(id)
    return NextResponse.json({ ok: true, data: data.summary })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal memuat summary event'
    const status = error instanceof ApiEventError ? error.status : message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500
    return NextResponse.json({ ok: false, error: message }, { status })
  }
}
