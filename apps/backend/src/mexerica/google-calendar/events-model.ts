// The shared pieces of the calendar service: views, Google's errors, the person's accounts and
// the Bot's permissions on them.
import { AppError } from '@/lib/errors'

import { enforceConfiguredConnectionPolicy } from '../connection-policy-store'

import { connectionId } from './connections'
import { listCalendars } from './google'
import { GoogleCalendarError } from './google-http'
import { personFields } from './meeting'
import { googleCalendarConnections, ready } from './store'
import { accessTokenFor, notFound, reconnect } from './tokens'

import type { ConnectionEffect } from '../connection-policy'
import type { GoogleCalendarListEntry, GoogleEvent, SendUpdates } from './google'
import type { GoogleFetch } from './google-http'
import type { GoogleCalendarConnection } from './store'

export type CalendarDeps = { fetch?: GoogleFetch; now?: () => number }

/**
 * The person in the app, or one of their Bots in a direct chat with them. A Bot with `needsChoice`
 * uses only what the person chose for it: with nothing saved, it gets nothing.
 */
export type CalendarActor = { kind: 'person' } | { kind: 'bot'; botId: string; needsChoice?: true }

export type Owner = { teamId: string; userId: string; membership: number }

export type CalendarView = {
  id: string
  name: string
  color: string | null
  primary: boolean
  accessRole: 'owner' | 'writer' | 'reader' | 'freeBusyReader'
  hidden: boolean
}

export type EventAttendeeView = {
  email: string
  self: boolean
  organizer: boolean
  responseStatus: string
}

export type CalendarEventView = {
  id: string
  source: 'google'
  accountId: string
  calendarId: string
  calendarName: string
  title: string
  start: string
  end: string
  allDay: boolean
  location: string | null
  attendees: EventAttendeeView[]
  recurring: boolean
  canEdit: boolean
  htmlLink: string | null
  /** This, `busyOnly` and `version` go to the person only, never to a Bot. */
  meetingLink?: string | null
  busyOnly?: true
  version?: string
}

export const MAX_WINDOW_DAYS = 62
export const MAX_CALENDARS = 20
export const MAX_EVENTS = 1000
const ROLES = new Set(['owner', 'writer', 'reader', 'freeBusyReader'])

export const refused = (code: string, message: string) => new AppError(403, code, message)

/** Google's answer, as an error the app and the Bot can act on. */
export function googleFailure(error: unknown): AppError {
  if (error instanceof AppError) return error
  if (!(error instanceof GoogleCalendarError)) {
    return new AppError(502, 'google_calendar_failed', 'Google Calendar did not answer')
  }
  if (error.status === 401) return reconnect()
  if (error.status === 404 || error.status === 410) {
    return new AppError(
      404,
      'google_calendar_event_not_found',
      'This event or calendar was not found',
    )
  }
  if (error.status === 412 || error.status === 409) {
    return new AppError(
      409,
      'google_calendar_event_changed',
      'The event changed meanwhile; read it again before changing it',
    )
  }
  if (error.status === 429 || error.reason.toLowerCase().includes('ratelimit')) {
    return new AppError(
      429,
      'google_calendar_rate_limited',
      'Google asked to slow down; try again later',
    )
  }
  if (error.status === 403) {
    return new AppError(
      403,
      'google_calendar_forbidden',
      'Google does not allow this on that calendar',
    )
  }
  if (error.status === 400) {
    return new AppError(400, 'google_calendar_invalid', 'Google refused these event details')
  }

  return new AppError(502, 'google_calendar_failed', 'Google Calendar did not answer')
}

export async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    throw googleFailure(error)
  }
}

/** Every effect is still allowed for this Bot on this calendar source, under its saved permissions. */
export async function allowSource(
  owner: Owner,
  actor: CalendarActor,
  connection: string,
  effects: ConnectionEffect[],
) {
  if (actor.kind !== 'bot') return
  const chosen = await enforceConfiguredConnectionPolicy(
    { teamId: owner.teamId, botId: actor.botId, connection },
    { effects, verified: true },
  )

  if (!chosen && actor.needsChoice) {
    throw refused('connection_policy_denied', 'This calendar is not enabled for this Bot')
  }
}

export const allowBot = (
  owner: Owner,
  actor: CalendarActor,
  connection: GoogleCalendarConnection,
  effects: ConnectionEffect[],
) => allowSource(owner, actor, `google-calendar:${connection._id.toHexString()}`, effects)

export async function accountsOf(owner: Owner): Promise<GoogleCalendarConnection[]> {
  await ready()

  return googleCalendarConnections()
    .find({ ...owner, status: 'active' })
    .sort({ createdAt: 1 })
    .toArray()
}

export async function account(owner: Owner, id: string): Promise<GoogleCalendarConnection> {
  await ready()
  const row = await googleCalendarConnections().findOne({ _id: connectionId(id), ...owner })

  if (!row || row.status === 'closing') throw notFound()
  if (row.status !== 'active') throw reconnect()

  return row
}

export const calendarView = (
  entry: GoogleCalendarListEntry,
  connection: GoogleCalendarConnection,
): CalendarView => ({
  id: entry.id,
  name: entry.summaryOverride ?? entry.summary ?? entry.id,
  color: entry.backgroundColor ?? null,
  primary: entry.primary === true,
  accessRole: (ROLES.has(entry.accessRole ?? '')
    ? entry.accessRole
    : 'reader') as CalendarView['accessRole'],
  hidden: connection.hiddenCalendarIds.includes(entry.id),
})

export async function calendarsOfAccount(connection: GoogleCalendarConnection, deps: CalendarDeps) {
  const token = await accessTokenFor(connection._id, deps)

  return {
    token,
    calendars: (await guarded(() => listCalendars(token, deps.fetch))).map((entry) =>
      calendarView(entry, connection),
    ),
  }
}

export const others = (event: GoogleEvent) =>
  (event.attendees ?? []).filter((attendee) => !attendee.self && !attendee.resource)

export const sharedWithOthers = (event: GoogleEvent) =>
  others(event).length > 0 || event.attendeesOmitted === true

export const updatesFor = (
  event: GoogleEvent | null,
  attendees: string[] | undefined,
): SendUpdates =>
  (attendees && attendees.length > 0) || (event && sharedWithOthers(event)) ? 'all' : 'none'

export function eventView(
  event: GoogleEvent,
  connection: GoogleCalendarConnection,
  calendar: Pick<CalendarView, 'id' | 'name'> & Partial<Pick<CalendarView, 'accessRole'>>,
  actor: CalendarActor,
): CalendarEventView {
  const allDay = Boolean(event.start?.date)
  const writable = calendar.accessRole === 'owner' || calendar.accessRole === 'writer'

  return {
    id: event.id,
    source: 'google',
    accountId: connection._id.toHexString(),
    calendarId: calendar.id,
    calendarName: calendar.name,
    title: event.summary ?? '',
    start: (allDay ? event.start?.date : event.start?.dateTime) ?? '',
    end: (allDay ? event.end?.date : event.end?.dateTime) ?? '',
    allDay,
    location: event.location ?? null,
    attendees: (event.attendees ?? [])
      .filter((attendee) => !attendee.resource && attendee.email)
      .map((attendee) => ({
        email: attendee.email!,
        self: attendee.self === true,
        organizer: attendee.organizer === true,
        responseStatus: attendee.responseStatus ?? 'needsAction',
      })),
    recurring: Boolean(event.recurringEventId || event.recurrence),
    canEdit:
      writable &&
      event.locked !== true &&
      (event.organizer?.self !== false || event.guestsCanModify === true),
    htmlLink: event.htmlLink ?? null,
    ...(actor.kind === 'person'
      ? {
          ...personFields(event, calendar.accessRole),
          ...(event.etag ? { version: event.etag } : {}),
        }
      : {}),
  }
}

/** A window of at most 62 days, start before end. */
export function checkWindow(from: string, to: string): { from: string; to: string } {
  const start = Date.parse(from)
  const end = Date.parse(to)

  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    throw new AppError(400, 'invalid_request', 'Give a start before the end')
  }
  if (end - start > MAX_WINDOW_DAYS * 24 * 60 * 60_000) {
    throw new AppError(
      400,
      'google_calendar_window',
      `Ask for at most ${String(MAX_WINDOW_DAYS)} days`,
    )
  }

  return { from: new Date(start).toISOString(), to: new Date(end).toISOString() }
}
