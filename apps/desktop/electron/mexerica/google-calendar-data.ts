import {
  parseGoogleCalendarEvent,
  parseGoogleCalendarEvents,
  parseGoogleCalendarFeed,
} from '../../shared/mexerica/google-calendar.ts'
import { call } from '../atlas/client.ts'

import { calendarPath, parsed, WRITE } from './google-calendar.ts'

import type {
  GoogleCalendarEvent,
  GoogleCalendarEventInput,
  GoogleCalendarEventRef,
  GoogleCalendarEvents,
  GoogleCalendarFeed,
} from '../../shared/mexerica/google-calendar.ts'

function eventPath(teamId: string, ref: GoogleCalendarEventRef) {
  const base = calendarPath(
    teamId,
    'accounts',
    ref.accountId,
    'calendars',
    ref.calendarId,
    'events',
  )

  return ref.eventId ? `${base}/${encodeURIComponent(ref.eventId)}` : base
}

export async function listGoogleCalendarEvents(
  teamId: string,
  from: string,
  to: string,
): Promise<GoogleCalendarEvents> {
  const query = new URLSearchParams({ from, to })

  return parsed(
    parseGoogleCalendarEvents(
      await call('GET', `${calendarPath(teamId, 'events')}?${query.toString()}`, undefined, {
        noRedirect: true,
      }),
    ),
  )
}

export async function createGoogleCalendarEvent(
  teamId: string,
  ref: GoogleCalendarEventRef,
  input: GoogleCalendarEventInput,
): Promise<GoogleCalendarEvent> {
  return parsed(
    parseGoogleCalendarEvent(
      await call('POST', eventPath(teamId, { ...ref, eventId: undefined }), input, WRITE),
    ),
  )
}

export async function updateGoogleCalendarEvent(
  teamId: string,
  ref: GoogleCalendarEventRef,
  input: GoogleCalendarEventInput,
): Promise<GoogleCalendarEvent> {
  if (!ref.eventId) throw new Error('This event has no id.')

  return parsed(parseGoogleCalendarEvent(await call('PATCH', eventPath(teamId, ref), input, WRITE)))
}

export async function deleteGoogleCalendarEvent(
  teamId: string,
  ref: GoogleCalendarEventRef,
): Promise<void> {
  if (!ref.eventId) throw new Error('This event has no id.')
  await call('DELETE', eventPath(teamId, ref), undefined, WRITE)
}

export async function addGoogleCalendarFeed(
  teamId: string,
  feed: { name: string; url: string },
): Promise<GoogleCalendarFeed> {
  return parsed(
    parseGoogleCalendarFeed(
      await call('POST', calendarPath(teamId, 'feeds'), { name: feed.name, url: feed.url }, WRITE),
    ),
  )
}

export async function renameGoogleCalendarFeed(
  teamId: string,
  feedId: string,
  name: string,
): Promise<GoogleCalendarFeed> {
  return parsed(
    parseGoogleCalendarFeed(
      await call('PATCH', calendarPath(teamId, 'feeds', feedId), { name }, WRITE),
    ),
  )
}

export async function removeGoogleCalendarFeed(teamId: string, feedId: string): Promise<void> {
  await call('DELETE', calendarPath(teamId, 'feeds', feedId), undefined, WRITE)
}

/** The events and calendar links the person opens in the app. */
export const googleCalendarDataChannels = {
  'mexerica:googleCalendarEvents': (_e: unknown, teamId: string, from: string, to: string) =>
    listGoogleCalendarEvents(teamId, from, to),
  'mexerica:googleCalendarCreateEvent': (
    _e: unknown,
    teamId: string,
    ref: GoogleCalendarEventRef,
    input: GoogleCalendarEventInput,
  ) => createGoogleCalendarEvent(teamId, ref, input),
  'mexerica:googleCalendarUpdateEvent': (
    _e: unknown,
    teamId: string,
    ref: GoogleCalendarEventRef,
    input: GoogleCalendarEventInput,
  ) => updateGoogleCalendarEvent(teamId, ref, input),
  'mexerica:googleCalendarDeleteEvent': (
    _e: unknown,
    teamId: string,
    ref: GoogleCalendarEventRef,
  ) => deleteGoogleCalendarEvent(teamId, ref),
  'mexerica:googleCalendarAddFeed': (
    _e: unknown,
    teamId: string,
    feed: { name: string; url: string },
  ) => addGoogleCalendarFeed(teamId, feed),
  'mexerica:googleCalendarRenameFeed': (
    _e: unknown,
    teamId: string,
    feedId: string,
    name: string,
  ) => renameGoogleCalendarFeed(teamId, feedId, name),
  'mexerica:googleCalendarRemoveFeed': (_e: unknown, teamId: string, feedId: string) =>
    removeGoogleCalendarFeed(teamId, feedId),
}
