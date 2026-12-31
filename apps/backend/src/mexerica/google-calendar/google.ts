// Google Calendar v3 at its fixed host: calendars and events.
import { call, defaultFetch } from './google-http'

import type { GoogleFetch } from './google-http'

const API = 'https://www.googleapis.com/calendar/v3'

const path = (...parts: string[]) => parts.map((part) => encodeURIComponent(part)).join('/')

export type GoogleCalendarListEntry = {
  id: string
  summary?: string
  summaryOverride?: string
  backgroundColor?: string
  primary?: boolean
  accessRole?: string
  hidden?: boolean
  deleted?: boolean
}

export type GoogleEventTime = { date?: string; dateTime?: string; timeZone?: string }

export type GoogleAttendee = {
  email?: string
  self?: boolean
  organizer?: boolean
  responseStatus?: string
  resource?: boolean
}

export type GoogleEvent = {
  id: string
  status?: string
  summary?: string
  description?: string
  location?: string
  start?: GoogleEventTime
  end?: GoogleEventTime
  attendees?: GoogleAttendee[]
  attendeesOmitted?: boolean
  organizer?: { email?: string; self?: boolean }
  recurringEventId?: string
  recurrence?: string[]
  htmlLink?: string
  etag?: string
  eventType?: string
  guestsCanModify?: boolean
  locked?: boolean
  hangoutLink?: string
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] }
  visibility?: string
}

const MAX_PAGES = 10

/** Every calendar of the account, page by page. */
export async function listCalendars(
  accessToken: string,
  fetchImpl: GoogleFetch = defaultFetch,
): Promise<GoogleCalendarListEntry[]> {
  const out: GoogleCalendarListEntry[] = []
  let pageToken: string | undefined

  for (let page = 0; page < MAX_PAGES; page++) {
    const query = new URLSearchParams({ maxResults: '250', showHidden: 'false' })

    if (pageToken) query.set('pageToken', pageToken)
    const body = (await call(
      accessToken,
      'GET',
      `${API}/users/me/calendarList?${query.toString()}`,
      undefined,
      fetchImpl,
    )) as { items?: GoogleCalendarListEntry[]; nextPageToken?: string }

    out.push(...(body.items ?? []).filter((item) => !item.deleted))
    pageToken = body.nextPageToken
    if (!pageToken) return out
  }

  return out
}

/** The events of one calendar in a window, recurring ones as single occurrences. */
export async function listEvents(
  accessToken: string,
  calendarId: string,
  window: { from: string; to: string; limit: number },
  fetchImpl: GoogleFetch = defaultFetch,
): Promise<{ items: GoogleEvent[]; truncated: boolean }> {
  const out: GoogleEvent[] = []
  let pageToken: string | undefined

  for (let page = 0; page < MAX_PAGES; page++) {
    const query = new URLSearchParams({
      timeMin: window.from,
      timeMax: window.to,
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: '250',
    })

    if (pageToken) query.set('pageToken', pageToken)
    const body = (await call(
      accessToken,
      'GET',
      `${API}/calendars/${path(calendarId)}/events?${query.toString()}`,
      undefined,
      fetchImpl,
    )) as { items?: GoogleEvent[]; nextPageToken?: string }

    out.push(...(body.items ?? []).filter((item) => item.status !== 'cancelled'))
    if (out.length >= window.limit) return { items: out.slice(0, window.limit), truncated: true }
    pageToken = body.nextPageToken
    if (!pageToken) return { items: out, truncated: false }
  }

  return { items: out, truncated: true }
}

export async function getEvent(
  accessToken: string,
  calendarId: string,
  eventId: string,
  fetchImpl: GoogleFetch = defaultFetch,
): Promise<GoogleEvent> {
  return (await call(
    accessToken,
    'GET',
    `${API}/calendars/${path(calendarId)}/events/${path(eventId)}`,
    undefined,
    fetchImpl,
  )) as GoogleEvent
}

/** `all` when guests are on the event, so Google tells them; `none` otherwise. */
export type SendUpdates = 'all' | 'none'

export async function insertEvent(
  accessToken: string,
  calendarId: string,
  event: Record<string, unknown>,
  sendUpdates: SendUpdates,
  fetchImpl: GoogleFetch = defaultFetch,
): Promise<GoogleEvent> {
  return (await call(
    accessToken,
    'POST',
    `${API}/calendars/${path(calendarId)}/events?sendUpdates=${sendUpdates}`,
    event,
    fetchImpl,
  )) as GoogleEvent
}

/** Changes only the fields given, and only if the event is still the version that was read. */
export async function patchEvent(
  accessToken: string,
  calendarId: string,
  eventId: string,
  patch: Record<string, unknown>,
  etag: string | undefined,
  sendUpdates: SendUpdates,
  fetchImpl: GoogleFetch = defaultFetch,
): Promise<GoogleEvent> {
  return (await call(
    accessToken,
    'PATCH',
    `${API}/calendars/${path(calendarId)}/events/${path(eventId)}?sendUpdates=${sendUpdates}`,
    patch,
    fetchImpl,
    etag ? { 'if-match': etag } : {},
  )) as GoogleEvent
}

export async function deleteEvent(
  accessToken: string,
  calendarId: string,
  eventId: string,
  etag: string | undefined,
  sendUpdates: SendUpdates,
  fetchImpl: GoogleFetch = defaultFetch,
): Promise<void> {
  await call(
    accessToken,
    'DELETE',
    `${API}/calendars/${path(calendarId)}/events/${path(eventId)}?sendUpdates=${sendUpdates}`,
    undefined,
    fetchImpl,
    etag ? { 'if-match': etag } : {},
  )
}
