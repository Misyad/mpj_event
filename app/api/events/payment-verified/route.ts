import { NextRequest, NextResponse } from 'next/server'
import { requireAdminPermission } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  try {
    await requireAdminPermission(request, 'participants.verify')
    await request.json().catch(() => null)
    return NextResponse.json(
      { ok: false, error: 'Endpoint payment-verified legacy dinonaktifkan. Gunakan verifikasi payment Laravel yang terikat payment record.' },
      { status: 410 },
    )
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : 'Gagal memproses payment verified' },
      { status: 400 },
    )
  }
}
