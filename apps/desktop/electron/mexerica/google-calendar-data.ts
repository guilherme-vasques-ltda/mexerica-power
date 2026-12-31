import { randomUUID } from 'node:crypto'

import {
  parseGoogleCalendarEvent,
  parseGoogleCalendarEvents,
  parseGoogleCalendarFeed,
} from '../../shared/mexerica/google-calendar.ts'
import { signedIn } from '../account-request.ts'
import { call } from '../atlas/client.ts'
import { atlasErrorInfo, buildAtlasError } from '../atlas/error.ts'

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

const UNANSWERED_MAX = 20

/** The new events no server answer confirmed yet and their ids, oldest first, per signed-in account. */
const unanswered = new WeakMap<AbortSignal, Map<string, string>>()

/**
 * An answer can be lost after Google made the event and invited the guests: saving the same event
 * again sends the same id, so the server gives that one back instead of making another.
 */
export async function createGoogleCalendarEvent(
  teamId: string,
  ref: GoogleCalendarEventRef,
  input: GoogleCalendarEventInput,
): Promise<GoogleCalendarEvent> {
  const account = await signedIn()
  const path = eventPath(teamId, { ...ref, eventId: undefined })
  const content = JSON.stringify([path, input])
  const ids = unanswered.get(account.signal) ?? new Map<string, string>()
  const id = ids.get(content) ?? randomUUID().replaceAll('-', '')

  unanswered.set(account.signal, ids.set(content, id))
  if (ids.size > UNANSWERED_MAX) ids.delete([...ids.keys()][0])
  const event = parsed(
    parseGoogleCalendarEvent(
      await call('POST', `${path}?newId=${id}`, input, { ...WRITE, account }),
    ),
  )

  if (ids.get(content) === id) ids.delete(content)

  return event
}

export async function updateGoogleCalendarEvent(
  teamId: string,
  ref: GoogleCalendarEventRef,
  input: GoogleCalendarEventInput,
): Promise<GoogleCalendarEvent> {
  if (!ref.eventId) throw new Error('This event has no id.')
  const query = ref.version ? `?ifVersion=${encodeURIComponent(ref.version)}` : ''
  let status = 0

  try {
    const onHttpError = (answered: number) => {
      status = answered
    }
    const path = `${eventPath(teamId, ref)}${query}`

    return parsed(
      parseGoogleCalendarEvent(await call('PATCH', path, input, { ...WRITE, onHttpError })),
    )
  } catch (error) {
    // Only a 4xx says for sure that nothing was saved; the app reads the calendar after the rest.
    const { message, code, details } = atlasErrorInfo(error)

    if (code && status >= 400 && status < 500) {
      // A conflict brings the event as it is now.
      const sent = details as { event?: unknown } | undefined
      const event = parseGoogleCalendarEvent(sent?.event) ?? undefined

      throw buildAtlasError(message, code, { ...sent, status, event })
    }
    throw error
  }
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
