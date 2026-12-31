// The person's Google calendars and calendars by link on the grid (MEP-1073, MEP-1074): each event
// placed on the days it covers, under one filter per Google account or calendar link.
import { EVENTS_WINDOW_DAYS } from '../../../shared/mexerica/google-calendar.ts'

import { localDay } from './calendarPersonal.ts'

import type {
  GoogleCalendarEvent,
  GoogleCalendarSource,
  GoogleCalendarState,
} from '../../../shared/mexerica/google-calendar.ts'
import type { CalendarSource } from './calendarSources.ts'
import type { ShownEvent } from './savingState.ts'

export type GoogleOccurrence = {
  key: string
  google: ShownEvent
  start: Date
  allDay: boolean
  status: 'scheduled'
  color: string
}

const DAY_MS = 24 * 60 * 60 * 1000

/** The filter an event sits under: its Google account, or its calendar link. */
export const googleSourceKey = (
  event: Pick<GoogleCalendarEvent, 'source' | 'accountId' | 'feedId'>,
) => (event.source === 'google' ? `google:${event.accountId ?? ''}` : `feed:${event.feedId ?? ''}`)

/** Where the event starts and (exclusively) ends, in local time. */
export function googleSpan(event: Pick<GoogleCalendarEvent, 'start' | 'end' | 'allDay'>) {
  if (event.allDay) return { start: localDay(event.start), end: localDay(event.end) }

  return { start: new Date(event.start), end: new Date(event.end) }
}

/**
 * The events in [start, end): a timed event on the day it starts, an all-day event on every day it
 * covers. An event the app cannot place is left out.
 */
export function googleOccurrences(
  events: readonly ShownEvent[],
  start: Date,
  end: Date,
): GoogleOccurrence[] {
  return events.flatMap((google) => {
    const span = googleSpan(google)

    if (Number.isNaN(span.start.getTime()) || Number.isNaN(span.end.getTime())) return []
    const placed = google.allDay
      ? span.start < end && span.end > start
      : span.start >= start && span.start < end

    if (!placed) return []
    const at = google.allDay && span.start < start ? start : span.start

    // A change not confirmed shows the event twice: at Google's time and at the asked one.
    const copy = google.save?.side === 'google' ? ':google' : ''

    return [
      {
        key: `${googleSourceKey(google)}:${google.calendarId ?? ''}:${google.id}@${String(at.getTime())}${copy}`,
        google,
        start: at,
        allDay: google.allDay,
        status: 'scheduled' as const,
        color: googleSourceKey(google),
      },
    ]
  })
}

/**
 * One filter per account and calendar link the server listed, or that an event came from, named as
 * the server names it; the count is the events read for it.
 */
export function googleFilterSources(
  events: readonly GoogleCalendarEvent[],
  sources: readonly Pick<GoogleCalendarSource, 'kind' | 'id' | 'name'>[],
): CalendarSource[] {
  const listed = new Map<string, CalendarSource>()
  const add = (key: string, kind: 'google' | 'feed', name: string) => {
    const known = listed.get(key)

    if (known) return known
    const source: CalendarSource = { key, kind, name, count: 0, color: key }

    listed.set(key, source)

    return source
  }

  for (const source of sources) {
    const key = source.kind === 'google' ? `google:${source.id}` : `feed:${source.id}`

    add(key, source.kind, source.name)
  }
  for (const event of events)
    add(googleSourceKey(event), event.source, event.calendarName).count += 1

  return [...listed.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key),
  )
}

/** The window the grid shows, as the server reads it; never longer than it lists. */
export function googleWindow(days: readonly Date[]): { from: string; to: string } | null {
  if (!days.length) return null
  const first = days[0]
  const last = days[days.length - 1]
  const from = new Date(first.getFullYear(), first.getMonth(), first.getDate())
  const end = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1)
  const to =
    end.getTime() - from.getTime() > EVENTS_WINDOW_DAYS * DAY_MS
      ? new Date(from.getTime() + EVENTS_WINDOW_DAYS * DAY_MS)
      : end

  return { from: from.toISOString(), to: to.toISOString() }
}

/** Whether there is anything to read: a Google account or (when offered) a calendar link. */
export const hasCalendars = (state: GoogleCalendarState | null | undefined) =>
  Boolean(
    state && (state.accounts.length > 0 || (state.feeds.available && state.feedList.length > 0)),
  )

/** The accounts an event can be created in. */
export const activeGoogleAccounts = (state: GoogleCalendarState | null) =>
  (state?.accounts ?? [])
    .filter(({ status }) => status === 'active')
    .map(({ id, label, email }) => ({ id, name: label ?? email }))
