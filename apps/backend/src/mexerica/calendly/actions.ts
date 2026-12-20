// What a Bot changes on the person's Calendly (MEP-1288): book, cancel, reschedule and mark who did
// not show up. Each one writes to people outside Mexerica (Calendly e-mails the guests), so each
// checks the Bot's permission on that account and keeps to the account's own meetings.
import { AppError } from '@/lib/errors'

import { calendlyId, usableAccount, withKey } from './access'
import { CalendlyApiError, calendlyCall, calendlyList, idOf, uriOf } from './api'
import { ownEventType } from './event-types'
import { eventView, inviteeView, ownEvent } from './service'

import type { CalendlyActor } from './access'
import type { CalendlyFetch, CalendlyInvitee } from './api'
import type { CalendlyDeps, Owner } from './connections'
import type { CalendlyEventView, CalendlyInviteeView } from './service'
import type { CalendlyConnection } from './store'

export type BookInput = {
  accountId: string
  eventTypeId: string
  start: string
  invitee: { name: string; email: string; timezone: string }
  location?: { kind: string; location?: string }
}

export type Booked = {
  eventId: string
  start: string
  invitee: { name: string; email: string }
  cancelUrl: string | null
  rescheduleUrl: string | null
}

/** Calendly's daily booking limit, as something the Bot can act on: offer a link instead. */
const bookingLimit = () =>
  new AppError(
    429,
    'calendly_booking_limit',
    'Calendly’s booking limit for this account was reached (5 a day on the free plan). Nothing was booked. Offer a single-use link (calendly_single_use_link) or the event type’s booking link instead.',
  )

const notBooked = () => new AppError(502, 'calendly_failed', 'Calendly did not book the meeting')

async function book(
  row: CalendlyConnection,
  token: string,
  input: Omit<BookInput, 'accountId'>,
  fetchImpl?: CalendlyFetch,
): Promise<Booked> {
  const type = await ownEventType(row, token, input.eventTypeId, fetchImpl)
  const start = Date.parse(input.start)

  if (!Number.isFinite(start) || start <= Date.now()) {
    throw new AppError(400, 'invalid_request', 'Give a start time in the future')
  }
  let json: unknown

  try {
    json = await calendlyCall(token, 'POST', '/invitees', {
      body: {
        event_type: type.uri,
        start_time: new Date(start).toISOString(),
        invitee: input.invitee,
        ...(input.location && { location: input.location }),
      },
      fetch: fetchImpl,
    })
  } catch (error) {
    if (error instanceof CalendlyApiError && error.status === 429) throw bookingLimit()
    throw error
  }
  const resource = (json as { resource?: Partial<CalendlyInvitee> & { event?: string } } | null)
    ?.resource
  const eventId = idOf(resource?.event, 'scheduled_events')

  if (!eventId) throw notBooked()

  return {
    eventId,
    start: new Date(start).toISOString(),
    invitee: { name: input.invitee.name, email: input.invitee.email },
    cancelUrl: resource?.cancel_url ?? null,
    rescheduleUrl: resource?.reschedule_url ?? null,
  }
}

/** Books one meeting on an open time of the person's event type; Calendly e-mails the guest. */
export async function bookMeeting(
  owner: Owner,
  input: BookInput,
  actor: CalendlyActor,
  deps: CalendlyDeps = {},
): Promise<{ booked: Booked }> {
  const row = await usableAccount(owner, input.accountId, actor, ['create'])

  return { booked: await withKey(row, (token) => book(row, token, input, deps.fetch)) }
}

async function cancel(token: string, eventId: string, reason: string, fetchImpl?: CalendlyFetch) {
  await calendlyCall(token, 'POST', `/scheduled_events/${calendlyId(eventId)}/cancellation`, {
    body: { reason },
    fetch: fetchImpl,
  })
}

const activeOnly = (event: CalendlyEventView) => {
  if (event.status !== 'active') {
    throw new AppError(409, 'calendly_already_canceled', 'This meeting is already canceled')
  }
}

/** Cancels one of the person's meetings, for every guest; Calendly e-mails them the reason. */
export async function cancelMeeting(
  owner: Owner,
  input: { accountId: string; eventId: string; reason?: string },
  actor: CalendlyActor,
  deps: CalendlyDeps = {},
): Promise<{ canceled: CalendlyEventView }> {
  const row = await usableAccount(owner, input.accountId, actor, ['delete'])

  return withKey(row, async (token) => {
    const event = eventView(row, await ownEvent(row, token, input.eventId, deps.fetch))

    activeOnly(event)
    await cancel(token, input.eventId, input.reason ?? '', deps.fetch)

    return { canceled: { ...event, status: 'canceled' } }
  })
}

async function guestsOf(token: string, eventId: string, fetchImpl?: CalendlyFetch) {
  return calendlyList<CalendlyInvitee>(
    token,
    `/scheduled_events/${calendlyId(eventId)}/invitees`,
    { count: 100 },
    fetchImpl,
  )
}

/**
 * Moves a one-guest meeting to a new time: books the new one first, then cancels the old one, so a
 * refused time changes nothing. The guest gets a cancellation and a new invitation from Calendly.
 */
export async function rescheduleMeeting(
  owner: Owner,
  input: { accountId: string; eventId: string; start: string; reason?: string },
  actor: CalendlyActor,
  deps: CalendlyDeps = {},
): Promise<{ booked: Booked; oldCanceled: boolean; note: string }> {
  const row = await usableAccount(owner, input.accountId, actor, ['edit'])

  return withKey(row, async (token) => {
    const old = await ownEvent(row, token, input.eventId, deps.fetch)

    activeOnly(eventView(row, old))
    const list = await guestsOf(token, input.eventId, deps.fetch)
    const guests = list.items.filter((each) => each.status === 'active')
    const typeId = idOf(old.event_type, 'event_types')
    const guest = guests[0]
    const single = !list.more && guests.length === 1 && (old.invitees_counter?.active ?? 1) === 1

    if (!single || !guest?.email || !typeId) {
      throw new AppError(
        409,
        'calendly_reschedule_link_only',
        'This meeting has more than one guest. Send each guest their reschedule link (calendly_meeting) instead.',
      )
    }
    const booked = await book(
      row,
      token,
      {
        eventTypeId: typeId,
        start: input.start,
        invitee: {
          name: guest.name ?? guest.email,
          email: guest.email,
          timezone: guest.timezone ?? row.timezone ?? 'UTC',
        },
      },
      deps.fetch,
    )
    const oldCanceled = await cancel(
      token,
      input.eventId,
      input.reason ?? 'Rescheduled',
      deps.fetch,
    )
      .then(() => true)
      .catch(() => false)

    return {
      booked,
      oldCanceled,
      note: oldCanceled
        ? 'The guest gets a cancellation e-mail and a new invitation from Calendly. Tell the person.'
        : 'The new meeting is booked but the old one could not be canceled. Tell the person to cancel it.',
    }
  })
}

/** Marks, or unmarks, that one guest of the person's meeting did not show up. */
export async function setNoShow(
  owner: Owner,
  input: { accountId: string; eventId: string; inviteeId: string; noShow: boolean },
  actor: CalendlyActor,
  deps: CalendlyDeps = {},
): Promise<{ invitee: CalendlyInviteeView }> {
  const row = await usableAccount(owner, input.accountId, actor, ['edit'])

  return withKey(row, async (token) => {
    await ownEvent(row, token, input.eventId, deps.fetch)
    const id = calendlyId(input.inviteeId)
    const guest = (await guestsOf(token, input.eventId, deps.fetch)).items.find(
      (each) => each.uri.split('/').pop() === id,
    )

    if (!guest) throw new AppError(404, 'calendly_item_not_found', 'This was not found in Calendly')
    let noShow = guest.no_show ?? null

    if (input.noShow && !noShow) {
      const json = (await calendlyCall(token, 'POST', '/invitee_no_shows', {
        body: { invitee: guest.uri },
        fetch: deps.fetch,
      })) as { resource?: { uri?: string } } | null

      noShow = { uri: json?.resource?.uri ?? uriOf('invitee_no_shows', 'new') }
    }
    if (!input.noShow && noShow) {
      const noShowId = idOf(noShow.uri, 'invitee_no_shows')

      if (noShowId) {
        await calendlyCall(token, 'DELETE', `/invitee_no_shows/${noShowId}`, { fetch: deps.fetch })
      }
      noShow = null
    }

    return { invitee: inviteeView({ ...guest, no_show: noShow }) }
  })
}
