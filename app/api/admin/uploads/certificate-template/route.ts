import { NextRequest, NextResponse } from 'next/server'
import { requireAdminPermission } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  try {
    await requireAdminPermission(request, 'events.update', { regionalScopedApi: true })
    return NextResponse.json(
      { ok: false, error: 'Upload template sertifikat belum tersedia melalui Laravel api-event' },
      { status: 410 },
    )
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal upload template sertifikat'
    return NextResponse.json({ ok: false, error: message }, { status: message === 'Unauthorized' ? 401 : 403 })
  }
}
