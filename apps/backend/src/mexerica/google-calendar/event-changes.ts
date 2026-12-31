// What the app and the Bots change in a person's Google calendars. The Bot path is narrower: it
// never invites anyone, never changes the guest list and never deletes an event other people are on.
import { AppError } from '@/lib/errors'

import { agentCalendarEnabled } from './agent-auth'
import {
  account,
  allowBot,
  calendarsOfAccount,
  eventView,
  googleFailure,
  guarded,
  others,
  refused,
  sharedWithOthers,
  updatesFor,
} from './events-model'
import { deleteEvent, getEvent, insertEvent, patchEvent } from './google'
import { GoogleCalendarError } from './google-http'

import type { CalendarActor, CalendarDeps, CalendarEventView, Owner } from './events-model'
import type { ConnectionEffect } from '../connection-policy'
import type { GoogleEvent } from './google'
import type { EventInput } from './input'

type Target = { accountId: string; calendarId: string }

function requireWrite(actor: CalendarActor) {
  if (actor.kind === 'bot' && agentCalendarEnabled()) {
    throw refused('google_calendar_read_only', 'This calendar can only be read')
  }
}

/** The account, a token and the calendar, which a Bot may use only when not hidden from it. */
async function targetCalendar(
  owner: Owner,
  target: Target,
  actor: CalendarActor,
  effects: ConnectionEffect[],
  deps: CalendarDeps,
) {
  requireWrite(actor)
  const connection = await account(owner, target.accountId)

  await allowBot(owner, actor, connection, effects)
  const { token, calendars } = await calendarsOfAccount(connection, deps)
  const calendar = calendars.find((item) => item.id === target.calendarId)

  if (!calendar || (actor.kind === 'bot' && calendar.hidden)) {
    throw new AppError(404, 'google_calendar_not_found', 'This calendar is not available')
  }
  if (calendar.accessRole !== 'owner' && calendar.accessRole !== 'writer') {
    throw refused('google_calendar_read_only', 'This calendar can only be read')
  }

  return { connection, token, calendar }
}

function eventTime(value: string, allDay: boolean, timeZone: string | undefined) {
  return allDay
    ? { date: value, dateTime: null }
    : { dateTime: value, date: null, ...(timeZone ? { timeZone } : {}) }
}

/** The fields Google gets for the input given; arrays are replaced only when given. */
function googleFields(input: EventInput, current: GoogleEvent | null): Record<string, unknown> {
  const fields: Record<string, unknown> = {}
  const allDay = input.allDay ?? Boolean(current?.start?.date)

  if (input.title !== undefined) fields.summary = input.title
  if (input.location !== undefined) fields.location = input.location ?? ''
  if (input.description !== undefined) fields.description = input.description ?? ''
  if (input.start !== undefined) fields.start = eventTime(input.start, allDay, input.timeZone)
  if (input.end !== undefined) fields.end = eventTime(input.end, allDay, input.timeZone)
  if (input.attendees !== undefined) {
    const kept = (current?.attendees ?? []).filter((attendee) => attendee.self || attendee.resource)

    fields.attendees = [
      ...kept,
      ...input.attendees
        .filter(
          (email) =>
            !kept.some((attendee) => attendee.email?.toLowerCase() === email.toLowerCase()),
        )
        .map((email) => {
          const before = current?.attendees?.find(
            (attendee) => attendee.email?.toLowerCase() === email.toLowerCase(),
          )

          return before ?? { email }
        }),
    ]
  }

  return fields
}

function botMayNotInvite(actor: CalendarActor, input: EventInput, current: GoogleEvent | null) {
  if (actor.kind !== 'bot' || input.attendees === undefined) return
  const before = new Set(
    others(current ?? { id: '' }).map((attendee) => attendee.email?.toLowerCase()),
  )
  const added = input.attendees.some((email) => !before.has(email.toLowerCase()))

  if (added || input.attendees.length !== before.size) {
    throw refused(
      'google_calendar_person_only',
      'Only the person can invite people or change the guest list, in the Mexerica app',
    )
  }
}

/** Whether an event of this calendar is the one this save asks for: title, times and guests. */
function asksFor(input: EventInput, made: CalendarEventView) {
  const guests = new Set(made.attendees.map((attendee) => attendee.email.toLowerCase()))

  return (
    made.title === input.title &&
    made.allDay === (input.allDay ?? false) &&
    Date.parse(made.start) === Date.parse(input.start ?? '') &&
    Date.parse(made.end) === Date.parse(input.end ?? '') &&
    (input.attendees ?? []).every((email) => guests.has(email.toLowerCase()))
  )
}

/** The event under this id; null when Google no longer has it. */
async function eventIfAny(token: string, calendarId: string, id: string, deps: CalendarDeps) {
  try {
    const event = await getEvent(token, calendarId, id, deps.fetch)

    return event.status === 'cancelled' ? null : event
  } catch (error) {
    if (error instanceof GoogleCalendarError && (error.status === 404 || error.status === 410))
      return null
    throw error
  }
}

export async function createEventFor(
  owner: Owner,
  target: Target,
  input: EventInput,
  actor: CalendarActor,
  deps: CalendarDeps = {},
  /** The id the app chose for this save, checked by the route. */
  newId?: string,
): Promise<CalendarEventView> {
  if (!input.title || !input.start || !input.end) {
    throw new AppError(400, 'invalid_request', 'An event needs a title, a start and an end')
  }
  botMayNotInvite(actor, input, null)
  const { connection, token, calendar } = await targetCalendar(
    owner,
    target,
    actor,
    ['create'],
    deps,
  )
  const view = (event: GoogleEvent) => eventView(event, connection, calendar, actor)
  const insert = (id?: string) =>
    insertEvent(
      token,
      calendar.id,
      { ...googleFields(input, null), ...(id ? { id } : {}) },
      updatesFor(null, input.attendees),
      deps.fetch,
    )

  return guarded(async () => {
    try {
      return view(await insert(newId))
    } catch (error) {
      if (!newId || !(error instanceof GoogleCalendarError) || error.status !== 409) throw error
    }
    // Google already has this id: the same save again after a lost answer. The event it made is
    // given back and nobody is invited twice; one deleted or changed since then is made anew.
    const made = await eventIfAny(token, calendar.id, newId, deps)
    const found = made && view(made)

    return found && asksFor(input, found) ? found : view(await insert())
  })
}

async function currentEvent(
  token: string,
  calendarId: string,
  eventId: string,
  deps: CalendarDeps,
) {
  const event = await guarded(() => getEvent(token, calendarId, eventId, deps.fetch))

  if (event.status === 'cancelled') {
    throw new AppError(
      404,
      'google_calendar_event_not_found',
      'This event or calendar was not found',
    )
  }

  return event
}

export async function updateEventFor(
  owner: Owner,
  target: Target & { eventId: string },
  input: EventInput,
  actor: CalendarActor,
  deps: CalendarDeps = {},
  /** The version the person was looking at; a newer one is refused before anything is written. */
  ifVersion?: string,
): Promise<CalendarEventView> {
  const { connection, token, calendar } = await targetCalendar(owner, target, actor, ['edit'], deps)
  const current = await currentEvent(token, calendar.id, target.eventId, deps)

  if (ifVersion !== undefined && ifVersion !== current.etag) {
    const { status, code, message } = googleFailure(new GoogleCalendarError(412, 'conditionNotMet'))
    // The person gets the event as it is now, so their app never has to write over it unseen.
    const details =
      actor.kind === 'person'
        ? { event: eventView(current, connection, calendar, actor) }
        : undefined

    throw new AppError(status, code, message, details)
  }

  botMayNotInvite(actor, input, current)
  if (actor.kind === 'bot' && current.recurrence) {
    throw refused(
      'google_calendar_series',
      'A Bot changes one occurrence at a time, never a whole repeating series',
    )
  }
  const updated = await guarded(() =>
    patchEvent(
      token,
      calendar.id,
      target.eventId,
      googleFields(input, current),
      current.etag,
      updatesFor(current, input.attendees),
      deps.fetch,
    ),
  )

  return eventView(updated, connection, calendar, actor)
}

export async function deleteEventFor(
  owner: Owner,
  target: Target & { eventId: string },
  actor: CalendarActor,
  deps: CalendarDeps = {},
): Promise<{ deleted: true }> {
  const { token, calendar } = await targetCalendar(owner, target, actor, ['delete'], deps)
  const current = await currentEvent(token, calendar.id, target.eventId, deps)

  if (actor.kind === 'bot' && sharedWithOthers(current)) {
    throw refused(
      'google_calendar_person_only',
      'Only the person can delete an event other people are on, in the Mexerica app',
    )
  }
  if (actor.kind === 'bot' && current.recurrence) {
    throw refused(
      'google_calendar_series',
      'A Bot deletes one occurrence at a time, never a whole repeating series',
    )
  }
  await guarded(() =>
    deleteEvent(
      token,
      calendar.id,
      target.eventId,
      current.etag,
      updatesFor(current, undefined),
      deps.fetch,
    ),
  )

  return { deleted: true }
}
