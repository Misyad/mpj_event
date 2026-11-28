import { NextRequest, NextResponse } from 'next/server'
import { requireAdminPermission } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string; certificateId: string }> }

async function unavailable(request: NextRequest) {
  try {
    await requireAdminPermission(request, 'events.update', { regionalScopedApi: true })
    return NextResponse.json(
      { ok: false, error: 'Sertifikat event belum tersedia melalui Laravel api-event' },
      { status: 410 },
    )
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal mengubah sertifikat event'
    return NextResponse.json({ ok: false, error: message }, { status: message === 'Unauthorized' ? 401 : 403 })
  }
}

export async function PATCH(request: NextRequest, _context: RouteContext) {
  return unavailable(request)
}

export async function DELETE(request: NextRequest, _context: RouteContext) {
  return unavailable(request)
}
