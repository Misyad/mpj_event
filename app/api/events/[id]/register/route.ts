import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { registerEventWithApiEvent } from '@/lib/api-event/events'
import { getOptionalPublicMutationSession, getPublicUserProfile } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = {
  params: Promise<{ id: string }>
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const session = await getOptionalPublicMutationSession(request)
    const { id } = await context.params
    const profile = session ? await getPublicUserProfile(session.userId) : null
    if (session && !profile) throw new Error('Profil user tidak ditemukan')

    const payload = await request.json()
    const registrationPayload = profile
      ? payload.registration_path === 'NIAM'
        ? { ...payload, niam: profile.niam }
        : {
            ...payload,
            full_name: profile.fullName,
            email: profile.email,
            whatsapp: profile.whatsapp,
            institution_name: profile.institution,
          }
      : payload
    const result = await registerEventWithApiEvent(
      id,
      registrationPayload,
      request.headers.get('idempotency-key'),
    )

    return NextResponse.json(
      {
        ok: true,
        data: result.participant,
        requiresPayment: result.requiresPayment,
        gatewayPending: result.gatewayPending,
        paymentId: result.paymentId,
        ticketCode: result.ticketCode,
        paymentStatus: result.paymentStatus,
      },
      { status: result.upstreamStatus },
    )
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : 'Pendaftaran gagal' },
      { status: error instanceof ApiEventError ? error.status : 400 },
    )
  }
}
