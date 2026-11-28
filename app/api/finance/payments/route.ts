import { NextRequest, NextResponse } from 'next/server'
import { requireAdminPermission } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  try {
    await requireAdminPermission(request, 'finance.read', { regionalScopedApi: true })
    return NextResponse.json(
      { ok: false, error: 'Monitoring payment belum tersedia pada Laravel canonical API.' },
      { status: 410 },
    )
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal memuat monitoring payment'
    const status = message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 500
    return NextResponse.json({ ok: false, error: message }, { status })
  }
}
