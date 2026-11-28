import { NextRequest, NextResponse } from 'next/server'
import { requireAdminPermission } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

const retired = () => NextResponse.json(
  { ok: false, error: 'Panitia event belum tersedia melalui Laravel api-event' },
  { status: 410 },
)

export async function GET(request: NextRequest, _context: RouteContext) {
  try {
    await requireAdminPermission(request, 'events.read', { regionalScopedApi: true })
    return retired()
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal memuat panitia event'
    return NextResponse.json({ ok: false, error: message }, { status: message === 'Unauthorized' ? 401 : 403 })
  }
}

export async function POST(request: NextRequest, _context: RouteContext) {
  try {
    await requireAdminPermission(request, 'events.update', { regionalScopedApi: true })
    return retired()
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal menyimpan panitia event'
    return NextResponse.json({ ok: false, error: message }, { status: message === 'Unauthorized' ? 401 : 403 })
  }
}
