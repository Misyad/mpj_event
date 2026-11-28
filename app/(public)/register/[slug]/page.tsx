import { notFound, redirect } from 'next/navigation'
import type { Metadata } from 'next'
import { getEventsFromApiEvent } from '@/lib/api-event/events'
import { isRegistrationOpenStatus } from '@/lib/event-status'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  robots: { index: false },
}

export default async function RegisterSlugPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const events = await getEventsFromApiEvent().catch(() => [])
  const event = events.find((event) => event.slug === slug || event.id === slug)
  if (!event || !isRegistrationOpenStatus(event.status)) notFound()

  redirect(`/events/${event.id}/register`)
}
