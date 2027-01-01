// The version of an event: only the person gets it, a change asked over an older one writes
// nothing, and moving one occurrence leaves its guests, reminders and series. Google is simulated.
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'

import * as policy from '../connection-policy-store'
import * as person from '../official-mcp/person'

import * as agentAuth from './agent-auth'
import * as availability from './availability'
import { createEventFor, updateEventFor } from './event-changes'
import { eventsFor } from './events'
import * as model from './events-model'
import * as feeds from './feeds/feeds'
import { createGoogleCalendarRoutes } from './routes'
import * as tokens from './tokens'
import { calendarToolModule } from './tools'

import type { CalendarActor, CalendarEventView, Owner } from './events-model'
import type { GoogleEvent } from './google'
import type { GoogleCalendarConnection } from './store'
import type { AuthVariables } from '@/lib/identity/request-variables'

const owner: Owner = { userId: 'person', teamId: 'team', membership: 1 }
const asPerson = { kind: 'person' } satisfies CalendarActor
const bot = { kind: 'bot', botId: 'bot' } satisfies CalendarActor
const connection: GoogleCalendarConnection = {
  ...owner,
  _id: new ObjectId(),
  email: 'ana@example.test',
  subject: 'ana',
  label: 'Ana',
  generation: 1,
  status: 'active',
  scopes: [],
  hiddenCalendarIds: [],
  createdAt: new Date(0),
  updatedAt: new Date(0),
}
const target = { accountId: connection._id.toHexString(), calendarId: 'c', eventId: 'series_1' }
const VERSION = '"100"'
const series = {
  id: 'series',
  etag: '"1"',
  summary: 'Weekly',
  recurrence: ['RRULE:FREQ=WEEKLY'],
}
const occurrence = {
  id: 'series_1',
  etag: VERSION,
  summary: 'Weekly',
  recurringEventId: 'series',
  start: { dateTime: '2026-12-01T10:00:00Z' },
  end: { dateTime: '2026-12-01T11:00:00Z' },
  attendees: [{ email: 'bia@example.test', responseStatus: 'accepted' }],
  reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 5 }] },
}
const moved = { start: '2026-12-01T14:00:00Z', end: '2026-12-01T15:00:00Z', allDay: false }

let stored: Record<string, GoogleEvent>
let writes: { method: string; id: string; body: unknown; ifMatch: string | null; updates: string }[]

const google = async (raw: string, init: RequestInit) => {
  const url = new URL(raw)

  if (url.pathname.endsWith('/calendarList'))
    return Response.json({ items: [{ id: 'c', accessRole: 'owner' }] })
  const id = url.pathname.split('/events/')[1]
  const method = init.method ?? 'GET'

  if (!id && method === 'GET') return Response.json({ items: [stored.series_1] })
  if (method === 'GET') return Response.json(stored[id!])
  const body = JSON.parse(init.body as string) as object

  writes.push({
    method,
    id: id ?? '',
    body,
    ifMatch: new Headers(init.headers).get('if-match'),
    updates: url.searchParams.get('sendUpdates') ?? '',
  })
  const key = id ?? 'series_1'

  stored[key] = { ...stored[key]!, ...body, etag: '"101"' }

  return Response.json(stored[key])
}

let restore: { mockRestore(): void }[]

beforeEach(() => {
  stored = structuredClone({ series, series_1: occurrence }) as Record<string, GoogleEvent>
  writes = []
  restore = [
    spyOn(agentAuth, 'agentCalendarEnabled').mockReturnValue(false),
    spyOn(tokens, 'accessTokenFor').mockResolvedValue('fixture-token'),
    spyOn(availability, 'googleCalendarAvailable').mockReturnValue(true),
    spyOn(availability, 'requireGoogleCalendar').mockReturnValue(undefined),
    spyOn(policy, 'enforceConfiguredConnectionPolicy').mockResolvedValue(true),
    spyOn(model, 'account').mockResolvedValue(connection),
    spyOn(model, 'accountsOf').mockResolvedValue([connection]),
    spyOn(feeds, 'feedEvents').mockResolvedValue({ events: [], sources: [] }),
    spyOn(feeds, 'feedsAvailable').mockReturnValue(false),
    spyOn(person, 'currentOwner').mockResolvedValue(owner),
  ]
})

afterEach(() => {
  for (const spy of restore) spy.mockRestore()
})

const window = { from: '2026-12-01T00:00:00.000Z', to: '2026-12-02T00:00:00.000Z' }
const read = async (actor: CalendarActor) =>
  (await eventsFor(owner, window, actor, { fetch: google })).events as CalendarEventView[]

describe('the version of an event', () => {
  test('goes to the person when reading, creating and changing, never to a Bot', async () => {
    const deps = { fetch: google }
    const input = { title: 'Weekly', start: moved.start, end: moved.end }

    expect((await read(asPerson))[0]?.version).toBe(VERSION)
    expect((await updateEventFor(owner, target, {}, asPerson, deps)).version).toBe('"101"')
    expect((await createEventFor(owner, target, input, asPerson, deps)).version).toBe('"101"')
    expect((await read(bot))[0]).not.toHaveProperty('version')
    expect(await updateEventFor(owner, target, {}, bot, deps)).not.toHaveProperty('version')
    expect(await createEventFor(owner, target, input, bot, deps)).not.toHaveProperty('version')
  })

  test('the Bot tool does not mention it', async () => {
    const tools = calendarToolModule({
      enabled: () => true,
      direct: {
        conversation: () => Promise.resolve({ ...owner, sessionId: 'bot', avatar: '05-rembrandt' }),
        humanTurn: () => Promise.resolve(true),
        chatTurn: () => Promise.resolve(false),
        member: () => Promise.resolve(true),
      },
      membership: () => Promise.resolve(owner.membership),
      calendar: { fetch: google },
    })
    const answer = await tools.handlers({
      ...owner,
      sessionId: 'bot',
      turnKey: 'turn',
      turnOrigin: 'user',
      locale: 'en',
    }).calendar_events!(window)

    expect(JSON.stringify(answer)).toContain('Weekly')
    expect(JSON.stringify(answer)).not.toContain('version')
  })
})

describe('changing one occurrence', () => {
  test('sends only the new times to that occurrence and keeps the rest', async () => {
    const view = await updateEventFor(owner, target, moved, asPerson, { fetch: google }, VERSION)

    expect(writes).toEqual([
      {
        method: 'PATCH',
        id: 'series_1',
        body: {
          start: { dateTime: moved.start, date: null },
          end: { dateTime: moved.end, date: null },
        },
        ifMatch: VERSION,
        updates: 'all',
      },
    ])
    expect(view.start).toBe(moved.start)
    expect(stored.series_1?.attendees).toEqual(occurrence.attendees)
    expect(stored.series_1).toMatchObject({ reminders: occurrence.reminders })
    expect(stored.series).toEqual(series)
  })

  const app = () => {
    const root = new Hono<{ Variables: AuthVariables & { teamId: string } }>()

    root.onError(errorHandler)
    root.use('*', async (c, next) => {
      c.set('userId', owner.userId)
      c.set('sessionId', 'session')
      c.set('teamId', owner.teamId)
      await next()
    })
    root.route('/calendar', createGoogleCalendarRoutes({ fetch: google }).team)

    return root
  }
  const patch = (query: string) =>
    app().request(`/calendar/accounts/${target.accountId}/calendars/c/events/series_1${query}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(moved),
    })

  test('over a version that is no longer the current one, nothing is written', async () => {
    const res = await patch(`?ifVersion=${encodeURIComponent('"99"')}`)

    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({
      error: {
        code: 'google_calendar_event_changed',
        details: { event: { id: 'series_1', version: VERSION } },
      },
    })
    expect(writes).toEqual([])
  })

  test('over the current version, and without one as published apps do, it is written', async () => {
    expect((await patch(`?ifVersion=${encodeURIComponent(VERSION)}`)).status).toBe(200)
    expect((await patch('')).status).toBe(200)
    expect(writes.map((write) => write.ifMatch)).toEqual([VERSION, '"101"'])
  })
})

describe('a change over an older version', () => {
  const deps = { fetch: google }
  const stale = (actor: CalendarActor) =>
    updateEventFor(owner, target, moved, actor, deps, '"99"').then(
      () => null,
      (error: { status: number; details?: { event?: CalendarEventView } }) => error,
    )

  test('brings the person the event as it is now, and an Agent nothing', async () => {
    const person = await stale(asPerson)
    const agent = await stale(bot)

    expect(person?.status).toBe(409)
    expect(person?.details?.event).toMatchObject({ id: 'series_1', version: VERSION })
    expect(agent?.status).toBe(409)
    expect(agent?.details).toBeUndefined()
    expect(writes).toEqual([])
  })
})
