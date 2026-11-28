import { NextRequest, NextResponse } from 'next/server'
import { requireAdminPermission } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

const retired = () => NextResponse.json(
  { ok: false, error: 'Sertifikat event belum tersedia melalui Laravel api-event' },
  { status: 410 },
)

async function authorize(request: NextRequest, permission: 'events.read' | 'events.update') {
  try {
    await requireAdminPermission(request, permission, { regionalScopedApi: true })
    return retired()
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal mengakses sertifikat event'
    return NextResponse.json({ ok: false, error: message }, { status: message === 'Unauthorized' ? 401 : 403 })
  }
}

export async function GET(request: NextRequest, _context: RouteContext) {
  return authorize(request, 'events.read')
}

export async function PATCH(request: NextRequest, _context: RouteContext) {
  return authorize(request, 'events.update')
}

export async function POST(request: NextRequest, _context: RouteContext) {
  return authorize(request, 'events.update')
}
