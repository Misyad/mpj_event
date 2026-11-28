import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { getPaymenkuChannelsWithApiEvent } from '@/lib/api-event/events'
import { requireAdminPermission } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  try {
    await requireAdminPermission(request, 'events.create', { regionalScopedApi: true })
    const channels = await getPaymenkuChannelsWithApiEvent()
    return NextResponse.json({ ok: true, data: channels })
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : 'Gagal mengambil channel Paymenku' },
      { status: error instanceof ApiEventError ? error.status : 400 },
    )
  }
}
