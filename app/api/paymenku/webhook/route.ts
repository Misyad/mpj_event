import { NextResponse } from 'next/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST() {
  return NextResponse.json(
    {
      ok: false,
      error: 'Endpoint callback lama dinonaktifkan. Callback Paymenku wajib langsung ke Laravel.',
    },
    { status: 410 },
  )
}
