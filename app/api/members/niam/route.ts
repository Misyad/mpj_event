import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { validateNiamWithApiEvent } from '@/lib/api-event/events'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  try {
    const value = request.nextUrl.searchParams.get('value')?.trim() ?? ''
    if (!value) return NextResponse.json({ ok: false, valid: false, error: 'NIAM wajib diisi' }, { status: 400 })
    const result = await validateNiamWithApiEvent(value)
    return NextResponse.json({ ok: true, valid: result.valid, data: result.data })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal validasi NIAM'
    const status = error instanceof ApiEventError ? error.status : 400
    return NextResponse.json({ ok: false, valid: false, error: message }, { status })
  }
}
