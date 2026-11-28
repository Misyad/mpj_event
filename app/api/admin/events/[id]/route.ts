import { NextRequest, NextResponse } from 'next/server'
import { ApiEventError } from '@/lib/api-event/client'
import {
  changeAdminEventStatusWithApiEvent,
  getAdminEventFromApiEvent,
  getAdminEventParticipantsFromApiEvent,
  updateAdminEventWithApiEvent,
} from '@/lib/api-event/events'
import { recordAdminActivity, requireAdminPermission } from '@/lib/server/rbac'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = {
  params: Promise<{ id: string }>
}

function adminError(error: unknown) {
  const message = error instanceof Error ? error.message : 'Gagal memproses event'
  const status = error instanceof ApiEventError
    ? error.status
    : message === 'Unauthorized'
      ? 401
      : message === 'Forbidden' || message.includes('Regional')
        ? 403
        : 500
  return NextResponse.json({ ok: false, error: message }, { status })
}

export async function GET(request: NextRequest, context: RouteContext) {
  const { id } = await context.params

  try {
    await Promise.all([
      requireAdminPermission(request, 'events.read', { regionalScopedApi: true }),
      requireAdminPermission(request, 'participants.read', { regionalScopedApi: true }),
    ])
    const [event, participants] = await Promise.all([
      getAdminEventFromApiEvent(id),
      getAdminEventParticipantsFromApiEvent(id),
    ])
    const payments = participants.map((participant) => participant.payment).filter(Boolean)
    return NextResponse.json({ ok: true, data: event, participants, payments })
  } catch (error) {
    return adminError(error)
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  const { id } = await context.params

  try {
    const actor = await requireAdminPermission(request, 'events.update', { regionalScopedApi: true })
    const payload = await request.json()
    const approvalReason = String(payload.approvalReason || payload.reason || '').trim()
    const event = await changeAdminEventStatusWithApiEvent(id, payload.status, approvalReason)
    const nextStatus = event.status

    if (nextStatus === 'published' || nextStatus === 'rejected') {
      await recordAdminActivity(actor, request, {
        action: nextStatus === 'published' ? 'event.approval_approved' : 'event.approval_rejected',
        entityType: 'event',
        entityId: event.id,
        metadata: { title: event.title, nextStatus, reason: approvalReason || null },
      })
    }
    return NextResponse.json({ ok: true, data: event })
  } catch (error) {
    return adminError(error)
  }
}

export async function PUT(request: NextRequest, context: RouteContext) {
  const { id } = await context.params

  try {
    await requireAdminPermission(request, 'events.update', { regionalScopedApi: true })
    const payload = await request.json()
    const event = await updateAdminEventWithApiEvent(id, payload)
    return NextResponse.json({ ok: true, data: event })
  } catch (error) {
    return adminError(error)
  }
}

export async function DELETE(request: NextRequest, _context: RouteContext) {
  try {
    await requireAdminPermission(request, 'events.delete', { regionalScopedApi: true })
    return NextResponse.json(
      { ok: false, error: 'Penghapusan event ditutup sampai semantik archive tersedia di Laravel api-event' },
      { status: 409 },
    )
  } catch (error) {
    return adminError(error)
  }
}
