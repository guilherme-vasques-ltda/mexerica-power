// What the person is told about each calendar's read, and what a Bot is not. Google is simulated.
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import * as policy from '../connection-policy-store'

import * as agentAuth from './agent-auth'
import * as availability from './availability'
import { eventsFor } from './events'
import * as model from './events-model'
import * as feeds from './feeds/feeds'
import * as tokens from './tokens'
import { CALENDAR_TOOLS, calendarToolModule } from './tools'

import type { Owner } from './events-model'
import type { GoogleCalendarConnection } from './store'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const owner: Owner = { userId: 'person', teamId: 'team', membership: 1 }
const person = { kind: 'person' } as const
const bot = { kind: 'bot', botId: 'bot' } as const
const window = { from: '2026-12-01T00:00:00.000Z', to: '2026-12-31T00:00:00.000Z' }
const STARTED = Date.parse('2026-12-10T12:00:00.000Z')
const accounts: GoogleCalendarConnection[] = ['Ana', 'Work'].map((label) => ({
  ...owner,
  _id: new ObjectId(),
  email: `${label}@example.test`,
  subject: label,
  label,
  generation: 1,
  status: 'active',
  scopes: [],
  hiddenCalendarIds: [],
  createdAt: new Date(0),
  updatedAt: new Date(0),
}))

type Failure = { list?: number; events?: number; only?: string }

/** Google where account `at` fails as `failures[at]` says; each call moves the clock on. */
function google(failures: Failure[] = []) {
  let now = STARTED
  const fetch = (raw: string, init: RequestInit) => {
    const url = new URL(raw)
    const at = Number(new Headers(init.headers).get('authorization')!.replace('Bearer ', ''))
    const list = url.pathname.endsWith('/calendarList')
    const only = failures[at]?.only
    const skipped = only !== undefined && !url.pathname.includes(`/calendars/${only}/`)
    let status = list ? failures[at]?.list : failures[at]?.events

    if (skipped && !list) status = undefined

    now += 1000
    if (status) return Promise.resolve(Response.json({ error: { status: 'failed' } }, { status }))

    return Promise.resolve(
      Response.json(
        list
          ? { items: [{ id: 'a' }, { id: 'b' }] }
          : { items: [{ id: `${String(at)}-event`, start: { dateTime: window.from } }] },
      ),
    )
  }

  return { fetch, now: () => now }
}

describe('when each calendar was last read', () => {
  let token: ReturnType<typeof spyOn<typeof tokens, 'accessTokenFor'>>
  let restore: { mockRestore(): void }[]

  beforeEach(() => {
    token = spyOn(tokens, 'accessTokenFor').mockImplementation((id) =>
      Promise.resolve(String(accounts.findIndex((account) => account._id.equals(id)))),
    )
    restore = [
      token,
      spyOn(agentAuth, 'agentCalendarEnabled').mockReturnValue(false),
      spyOn(availability, 'googleCalendarAvailable').mockReturnValue(true),
      spyOn(model, 'accountsOf').mockResolvedValue(accounts),
      spyOn(policy, 'enforceConfiguredConnectionPolicy').mockResolvedValue(true),
      spyOn(feeds, 'feedEvents').mockResolvedValue({
        events: [],
        sources: [
          {
            kind: 'feed',
            id: 'gym',
            name: 'Gym',
            status: 'complete',
            readAt: '2026-12-10T11:58:00.000Z',
          },
          { kind: 'feed', id: 'gone', name: 'Gone', status: 'unavailable', reason: 'failed' },
        ],
      }),
    ]
  })

  afterEach(() => {
    for (const spy of restore) spy.mockRestore()
  })

  test('one account fails and the other is read, with the instant its read started', async () => {
    const { events, sources } = await eventsFor(owner, window, person, google([{}, { list: 500 }]))

    expect(events.map((event) => event.id)).toEqual(['0-event', '0-event'])
    expect(sources.slice(0, 2)).toEqual([
      expect.objectContaining({ status: 'complete', readAt: new Date(STARTED).toISOString() }),
      {
        kind: 'google',
        id: accounts[1]!._id.toHexString(),
        name: 'Work',
        status: 'unavailable',
        reason: 'failed',
      },
    ])
    expect(sources[2]).toHaveProperty('readAt', '2026-12-10T11:58:00.000Z')
    expect(sources[3]).toHaveProperty('reason', 'failed')
  })

  test.each([
    [429, 'rate_limited'],
    [401, 'reconnect'],
    [500, 'failed'],
  ])('a %i on the calendar list says %s and no readAt', async (status, reason) => {
    const { sources } = await eventsFor(owner, window, person, google([{ list: status }]))

    expect(sources[0]).toMatchObject({ status: 'unavailable', reason })
    expect(sources[0]).not.toHaveProperty('readAt')
  })

  test('a renewal Google refused says to connect again', async () => {
    token.mockRejectedValueOnce(tokens.reconnect())
    const { sources } = await eventsFor(owner, window, person, google())

    expect(sources[0]).toMatchObject({ status: 'unavailable', reason: 'reconnect' })
  })

  test.each([
    [429, 'rate_limited'],
    [401, 'reconnect'],
    [500, 'failed'],
  ])('every events read answering %i is partial with %s and no readAt', async (status, reason) => {
    const { events, sources } = await eventsFor(owner, window, person, google([{ events: status }]))

    expect(events.map((event) => event.id)).toEqual(['1-event', '1-event'])
    expect(sources[0]).toMatchObject({ status: 'partial', reason })
    expect(sources[0]).not.toHaveProperty('readAt')
  })

  test('when only some calendars fail the account is part read', async () => {
    const failures = [{ events: 429, only: 'a' }]
    const { events, sources } = await eventsFor(owner, window, person, google(failures))

    expect(events).toHaveLength(3)
    expect(sources[0]).toMatchObject({ status: 'partial', readAt: new Date(STARTED).toISOString() })
    expect(sources[0]).not.toHaveProperty('reason')
  })

  test('a Bot is still told part when every events read fails', async () => {
    const { sources } = await eventsFor(owner, window, bot, google([{ events: 429 }]))

    expect(sources[0]).toStrictEqual({
      kind: 'google',
      id: accounts[0]!._id.toHexString(),
      name: 'Ana',
      status: 'partial',
    } as (typeof sources)[number])
  })

  test("a Bot's answer has neither field, from the service or from its tool", async () => {
    const answer = await eventsFor(owner, window, bot, google([{}, { list: 429 }]))
    const expected = [
      { kind: 'google', id: accounts[0]!._id.toHexString(), name: 'Ana', status: 'complete' },
      { kind: 'google', id: accounts[1]!._id.toHexString(), name: 'Work', status: 'unavailable' },
      { kind: 'feed', id: 'gym', name: 'Gym', status: 'complete' },
      { kind: 'feed', id: 'gone', name: 'Gone', status: 'unavailable' },
    ]

    expect(answer.sources).toStrictEqual(expected as typeof answer.sources)

    const ctx = {
      ...owner,
      sessionId: 'bot',
      turnKey: 'turn',
      turnOrigin: 'user',
      locale: 'en',
    } satisfies PreviewToolContext
    const tools = calendarToolModule({
      enabled: () => true,
      direct: {
        conversation: () => Promise.resolve({ ...ctx, avatar: '05-rembrandt' }),
        humanTurn: () => Promise.resolve(true),
        chatTurn: () => Promise.resolve(false),
        member: () => Promise.resolve(true),
      },
      membership: () => Promise.resolve(owner.membership),
      calendar: google([{}, { list: 429 }]),
    })
    const output = JSON.stringify(await tools.handlers(ctx)[CALENDAR_TOOLS.events]!(window))

    expect(output).toContain('unavailable')
    expect(output).not.toMatch(/readAt|reason|rate_limited/u)
  })
})
