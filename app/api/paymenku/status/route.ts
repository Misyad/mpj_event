import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { getPaymenkuStatusWithApiEvent } from '@/lib/api-event/events'
import { requireAdminPermission } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  try {
    await requireAdminPermission(request, 'events.create', { regionalScopedApi: true })
    const status = await getPaymenkuStatusWithApiEvent()
    return NextResponse.json({ ok: true, data: status })
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : 'Gagal membaca status Paymenku' },
      { status: error instanceof ApiEventError ? error.status : 400 },
    )
  }
}
