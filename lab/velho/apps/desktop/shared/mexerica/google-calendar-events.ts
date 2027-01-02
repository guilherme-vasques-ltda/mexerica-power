/** One Google account's calendars and the events of the Calendars screen (MEP-1073, MEP-1074). */
import { oneOf, optionalText, record, text, textOrNull } from './json-shape.ts'

export type GoogleCalendarAccessRole = 'owner' | 'writer' | 'reader' | 'freeBusyReader'

export type GoogleCalendarCalendar = {
  id: string
  name: string
  color: string | null
  primary: boolean
  accessRole: GoogleCalendarAccessRole
  hidden: boolean
}

export type GoogleCalendarAttendee = {
  email: string
  self: boolean
  organizer: boolean
  responseStatus: string
}

export type GoogleCalendarEvent = {
  id: string
  source: 'google' | 'feed'
  accountId?: string
  feedId?: string
  calendarId?: string
  calendarName: string
  title: string
  /** 'YYYY-MM-DD' when allDay (the end is exclusive); otherwise ISO with an offset. */
  start: string
  end: string
  allDay: boolean
  location: string | null
  attendees: GoogleCalendarAttendee[]
  recurring: boolean
  canEdit: boolean
  htmlLink: string | null
  meetingLink?: string
  busyOnly?: true
  /** Google's version of the event; absent on a server from before it. */
  version?: string
}

export type GoogleCalendarSource = {
  kind: 'google' | 'feed'
  id: string
  name: string
  status: 'complete' | 'partial' | 'unavailable'
  /** When the read started; absent when unavailable and on a server from before it. */
  readAt?: string
  /** Why nothing of the source was read, whatever its status. */
  reason?: GoogleCalendarReadFailure
}

const READ_FAILURES = ['reconnect', 'rate_limited', 'failed'] as const

export type GoogleCalendarReadFailure = (typeof READ_FAILURES)[number]

const readingOf = (row: Record<string, unknown>) => ({
  ...(text(row.readAt) && Number.isFinite(Date.parse(row.readAt)) ? { readAt: row.readAt } : {}),
  ...(oneOf(row.reason, READ_FAILURES) ? { reason: row.reason } : {}),
})

export type GoogleCalendarEvents = {
  events: GoogleCalendarEvent[]
  sources: GoogleCalendarSource[]
}

export function parseGoogleCalendarCalendars(value: unknown): GoogleCalendarCalendar[] | null {
  const list = record(value)?.calendars

  if (!Array.isArray(list)) return null

  return list.flatMap((item): GoogleCalendarCalendar[] => {
    const row = record(item)

    if (
      !row ||
      !text(row.id) ||
      !text(row.name) ||
      !textOrNull(row.color ?? null) ||
      typeof row.primary !== 'boolean' ||
      !oneOf(row.accessRole, ['owner', 'writer', 'reader', 'freeBusyReader'] as const) ||
      typeof row.hidden !== 'boolean'
    ) {
      return []
    }

    return [
      {
        id: row.id,
        name: row.name,
        color: (row.color as string | null | undefined) ?? null,
        primary: row.primary,
        accessRole: row.accessRole,
        hidden: row.hidden,
      },
    ]
  })
}

function parseAttendees(value: unknown): GoogleCalendarAttendee[] | null {
  if (value === undefined) return []
  if (!Array.isArray(value)) return null

  return value.flatMap((item): GoogleCalendarAttendee[] => {
    const row = record(item)

    return row && text(row.email)
      ? [
          {
            email: row.email,
            self: row.self === true,
            organizer: row.organizer === true,
            responseStatus: text(row.responseStatus) ? row.responseStatus : 'needsAction',
          },
        ]
      : []
  })
}

/** An https address without a user or password in it, or null. */
export function httpsAddress(value: unknown): URL | null {
  const url = typeof value === 'string' ? URL.parse(value) : null

  return url?.protocol === 'https:' && !url.username && !url.password ? url : null
}

/** The event's page on Google, the only place "Open in Google Calendar" may lead. */
export function googleEventPage(value: unknown): string | null {
  const url = httpsAddress(value)

  return url && (url.hostname === 'google.com' || url.hostname.endsWith('.google.com'))
    ? url.href
    : null
}

const EVENT_TEXT = ['id', 'calendarName', 'title', 'start', 'end'] as const
const EVENT_REFS = ['accountId', 'feedId', 'calendarId'] as const
const EVENT_NULLABLE = ['location', 'htmlLink'] as const

function eventShape(row: Record<string, unknown>): boolean {
  return (
    EVENT_TEXT.every((key) => text(row[key])) &&
    EVENT_REFS.every((key) => optionalText(row[key])) &&
    EVENT_NULLABLE.every((key) => textOrNull(row[key] ?? null)) &&
    oneOf(row.source, ['google', 'feed'] as const) &&
    typeof row.allDay === 'boolean'
  )
}

function meetingFields(row: Record<string, unknown>) {
  const meetingLink = httpsAddress(row.meetingLink)?.href

  return {
    ...(meetingLink ? { meetingLink } : {}),
    ...(row.busyOnly === true ? { busyOnly: true as const } : {}),
    ...(text(row.version) ? { version: row.version } : {}),
  }
}

export function parseGoogleCalendarEvent(value: unknown): GoogleCalendarEvent | null {
  const row = record(value)
  const attendees = parseAttendees(row?.attendees)

  if (!row || !attendees || !eventShape(row)) return null
  const source = row.source as GoogleCalendarEvent['source']
  const refs = Object.fromEntries(
    EVENT_REFS.flatMap((key) => (text(row[key]) ? [[key, row[key]]] : [])),
  )

  return {
    id: row.id as string,
    source,
    ...refs,
    calendarName: row.calendarName as string,
    title: row.title as string,
    start: row.start as string,
    end: row.end as string,
    allDay: row.allDay as boolean,
    location: (row.location as string | null | undefined) ?? null,
    attendees,
    recurring: row.recurring === true,
    canEdit: row.canEdit === true && source === 'google',
    htmlLink: (row.htmlLink as string | null | undefined) ?? null,
    ...meetingFields(row),
  }
}

export function parseGoogleCalendarEvents(value: unknown): GoogleCalendarEvents | null {
  const body = record(value)

  if (!body || !Array.isArray(body.events)) return null
  const sources = Array.isArray(body.sources) ? body.sources : []

  return {
    events: body.events.flatMap((item) => parseGoogleCalendarEvent(item) ?? []),
    sources: sources.flatMap((item): GoogleCalendarSource[] => {
      const row = record(item)

      return row &&
        oneOf(row.kind, ['google', 'feed'] as const) &&
        text(row.id) &&
        text(row.name) &&
        oneOf(row.status, ['complete', 'partial', 'unavailable'] as const)
        ? [{ kind: row.kind, id: row.id, name: row.name, status: row.status, ...readingOf(row) }]
        : []
    }),
  }
}
