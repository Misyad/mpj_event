import type { RowDataPacket } from 'mysql2/promise'
import { NextResponse } from 'next/server'
import { withDb } from '@/lib/server/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const REQUIRED_TABLES = [
  'migrations',
  'users',
  'admin_sessions',
  'role_permissions',
  'events',
  'event_api_nonces',
] as const

export async function GET() {
  try {
    await withDb(async (db) => {
      await db.query('SELECT 1 AS ok')
      const [rows] = await db.query<Array<RowDataPacket & { table_name: string }>>(
        `
          SELECT table_name
          FROM information_schema.tables
          WHERE table_schema = DATABASE()
            AND table_name IN (?)
        `,
        [REQUIRED_TABLES],
      )
      const existing = new Set(rows.map((row) => String(row.table_name)))
      const missing = REQUIRED_TABLES.filter((table) => !existing.has(table))
      if (missing.length > 0) throw new Error(`Missing required database tables: ${missing.join(', ')}`)
    })

    return NextResponse.json({ ok: true })
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : 'Unknown database error',
      },
      { status: 503 },
    )
  }
}
