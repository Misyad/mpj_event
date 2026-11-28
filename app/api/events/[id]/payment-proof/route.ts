import { NextResponse } from 'next/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST() {
  return NextResponse.json(
    {
      ok: false,
      error: 'Endpoint upload lama tidak lagi tersedia; gunakan upload berbasis token pembayaran.',
    },
    { status: 410 },
  )
}
