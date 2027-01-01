import { AppError } from '@/lib/errors'
import { keepShared, readShared, takeShared } from '@/mexerica/shared-memory'

import { TICKET_MS } from './limits'
import { claimPlace } from './shared-places'

import type { CallTicket, RelaySlots } from './limits'

// The app asks for a call and connects to it in two requests, and the second may reach another
// server (MEP-2656): the ticket waits where all of them see it. Who speaks is looked up again there.
const name = (userId: string, id: string) => `voice-call:${userId}:${id}`

/** Shows the call to every server, or refuses it when the person is already on one elsewhere. */
export async function shareTicket(
  slots: RelaySlots,
  { who: _who, ...ticket }: CallTicket,
  limit: number,
) {
  if (!(await claimPlace(ticket.userId, ticket.id, limit))) {
    slots.release(ticket.id)
    throw new AppError(409, 'voice_call_active', 'A live call is already open for this person')
  }
  await keepShared(name(ticket.userId, ticket.id), ticket, TICKET_MS)
}

/** The ticket, once, from this server or the one that opened it. */
export async function takeTicket(slots: RelaySlots, id: string, userId: string) {
  const here = slots.take(id, userId)
  const shared = takeShared<CallTicket>(name(userId, id))

  if (here) return here
  const ticket = await shared

  if (!ticket) return undefined
  slots.open(ticket, id)

  return slots.take(id, userId)
}

/** Frees the places here of calls this person already connected on another server. */
export async function freeTakenElsewhere(slots: RelaySlots, userId: string) {
  for (const id of slots.waiting(userId)) {
    if (!(await readShared(name(userId, id)))) slots.release(id)
  }
}
