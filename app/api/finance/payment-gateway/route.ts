import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import { getPaymentGatewayCredentialWithApiEvent, savePaymentGatewayCredentialWithApiEvent } from '@/lib/api-event/events'
import { recordAdminActivity, requireSuperAdmin } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function jsonError(error: unknown) {
  const message = error instanceof Error ? error.message : 'Gagal memproses payment gateway'
  const status = error instanceof ApiEventError ? error.status : message === 'Unauthorized' ? 401 : message === 'Forbidden' ? 403 : 400
  return NextResponse.json({ ok: false, error: message }, { status })
}

export async function GET(request: NextRequest) {
  try {
    await requireSuperAdmin(request)
    const data = await getPaymentGatewayCredentialWithApiEvent()
    return NextResponse.json({ ok: true, data })
  } catch (error) {
    return jsonError(error)
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const actor = await requireSuperAdmin(request)
    const payload = await request.json()
    const result = await savePaymentGatewayCredentialWithApiEvent(payload)
    await recordAdminActivity(actor, request, {
      action: 'payment_gateway.pusat_updated',
      entityType: 'payment_gateway',
      entityId: 'pusat:paymenku',
      metadata: {
        provider: 'paymenku',
        ownerType: 'pusat',
        isActive: payload.isActive ?? payload.is_active ?? true,
      },
    })
    return NextResponse.json({ ok: true, data: result, ...result })
  } catch (error) {
    return jsonError(error)
  }
}
