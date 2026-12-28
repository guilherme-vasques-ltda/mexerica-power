// How many calendars are read from Google at the same time, and that the answer is the one a
// calendar-by-calendar read gives. Google is simulated.
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import * as policy from '../connection-policy-store'

import * as agentAuth from './agent-auth'
import * as agentMcp from './agent-mcp'
import * as availability from './availability'
import { eventsFor } from './events'
import * as model from './events-model'
import * as feeds from './feeds/feeds'
import * as tokens from './tokens'

import type { Owner } from './events-model'
import type { GoogleCalendarConnection } from './store'

/** A calendar of `events` events; `fail` is the status Google answers instead. */
type FakeCalendar = { events: number; fail?: number }

const PAGE = 250
const owner: Owner = { userId: 'person', teamId: 'team', membership: 1 }
const person = { kind: 'person' } as const
const bot = { kind: 'bot', botId: 'bot' } as const
const window = { from: '2026-12-01T00:00:00.000Z', to: '2026-12-31T00:00:00.000Z' }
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

const startOf = (calendar: number, event: number) =>
  new Date(Date.UTC(2026, 11, 1 + ((event * 7 + calendar) % 28), event % 24)).toISOString()

/** Google with these calendars per account, answering each call after `delay()` ms. */
function slowGoogle(byAccount: FakeCalendar[][], delay: () => number) {
  const seen = { calls: 0, now: 0, most: 0 }
  const answer = async (body: unknown, status = 200) => {
    seen.calls += 1
    seen.now += 1
    seen.most = Math.max(seen.most, seen.now)
    await Bun.sleep(delay())
    seen.now -= 1

    return Response.json(body, { status })
  }
  const fetch = (raw: string, init: RequestInit) => {
    const url = new URL(raw)
    const at = Number(new Headers(init.headers).get('authorization')!.replace('Bearer ', ''))

    if (url.pathname.endsWith('/calendarList')) {
      return answer({ items: byAccount[at]!.map((_, id) => ({ id: String(id) })) })
    }
    const id = Number(/calendars\/(\d+)\/events$/u.exec(url.pathname)![1])
    const calendar = byAccount[at]![id]!
    const from = Number(url.searchParams.get('pageToken') ?? 0)
    const to = Math.min(calendar.events, from + PAGE)

    if (calendar.fail) return answer({ error: { status: 'failed' } }, calendar.fail)

    return answer({
      items: Array.from({ length: to - from }, (_, index) => ({
        id: `${String(at)}-${String(id)}-${String(from + index)}`,
        start: { dateTime: startOf(id, from + index) },
      })),
      ...(to < calendar.events ? { nextPageToken: String(to) } : {}),
    })
  }

  return { fetch, seen }
}

/** What reading one calendar after the other answers: ids in order, and each account's status. */
function oneByOne(byAccount: FakeCalendar[][]) {
  const events: { id: string; start: string }[] = []
  const status = byAccount.map((calendars, at) => {
    let partial = calendars.length > model.MAX_CALENDARS

    for (const [id, calendar] of calendars.slice(0, model.MAX_CALENDARS).entries()) {
      const room = model.MAX_EVENTS - events.length

      if (calendar.fail) partial = true
      else {
        for (let event = 0; event < Math.min(calendar.events, room); event++) {
          events.push({
            id: `${String(at)}-${String(id)}-${String(event)}`,
            start: startOf(id, event),
          })
        }
      }
      if (events.length >= model.MAX_EVENTS) {
        partial = true
        break
      }
    }

    return partial ? 'partial' : 'complete'
  })

  events.sort((a, b) => a.start.localeCompare(b.start))

  return { ids: events.map((event) => event.id), status }
}

/** The same numbers in every run, so a failing case can be repeated. */
function seeded(seed: number) {
  let state = seed

  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648

    return state / 2_147_483_648
  }
}

describe('reading several Google calendars', () => {
  let agentMode: ReturnType<typeof spyOn<typeof agentAuth, 'agentCalendarEnabled'>>
  let token: ReturnType<typeof spyOn<typeof tokens, 'accessTokenFor'>>
  let restore: { mockRestore(): void }[]

  beforeEach(() => {
    agentMode = spyOn(agentAuth, 'agentCalendarEnabled').mockReturnValue(false)
    token = spyOn(tokens, 'accessTokenFor').mockImplementation((id) =>
      Promise.resolve(String(accounts.findIndex((account) => account._id.equals(id)))),
    )
    restore = [
      agentMode,
      token,
      spyOn(availability, 'googleCalendarAvailable').mockReturnValue(true),
      spyOn(model, 'accountsOf').mockResolvedValue(accounts),
      spyOn(policy, 'enforceConfiguredConnectionPolicy').mockResolvedValue(true),
      spyOn(feeds, 'feedEvents').mockResolvedValue({ events: [], sources: [] }),
    ]
  })

  afterEach(() => {
    for (const spy of restore) spy.mockRestore()
  })

  const read = async (byAccount: FakeCalendar[][], delay: () => number) => {
    const google = slowGoogle(byAccount, delay)
    const { events, sources } = await eventsFor(owner, window, person, { fetch: google.fetch })

    return {
      answer: { ids: events.map((event) => event.id), status: sources.map((item) => item.status) },
      seen: google.seen,
    }
  }

  test('a person waits for five calendars at a time, with one token and the same calls', async () => {
    const calendars = Array.from({ length: 12 }, () => ({ events: 20 }))
    const { answer, seen } = await read([calendars, []], () => 20)

    expect(answer).toEqual(oneByOne([calendars, []]))
    expect(seen.most).toBe(5)
    // One calendar list per account and one page per calendar.
    expect(seen.calls).toBe(2 + 12)
    expect(token).toHaveBeenCalledTimes(accounts.length)
  })

  test('the Bot path with its own consent still reads one calendar at a time', async () => {
    let now = 0
    let most = 0

    agentMode.mockReturnValue(true)
    restore.push(
      spyOn(agentAuth, 'agentAccessTokenFor').mockResolvedValue('bot'),
      spyOn(agentMcp, 'listCalendars').mockResolvedValue(
        Array.from({ length: 7 }, (_, id) => ({ id: String(id) })),
      ),
    )
    const list = spyOn(agentMcp, 'listEvents').mockImplementation(async (_token, id) => {
      now += 1
      most = Math.max(most, now)
      await Bun.sleep(5)
      now -= 1

      return { items: [{ id }], truncated: false }
    })

    restore.push(list)
    const { events } = await eventsFor(owner, window, bot)

    expect(events).toHaveLength(14)
    expect(most).toBe(1)
    expect(list.mock.calls.slice(0, 7).map((call) => call[1])).toEqual('0123456'.split(''))
  })

  const cases: [string, FakeCalendar[][]][] = [
    ['no calendars', [[], []]],
    ['several pages', [[{ events: 600 }, { events: 3 }], [{ events: 251 }]]],
    [
      'failures among good calendars',
      [
        [{ events: 5 }, { events: 9, fail: 403 }, { events: 7 }],
        [{ events: 1, fail: 500 }, { events: 2 }],
      ],
    ],
    ['more than 20 calendars', [Array.from({ length: 23 }, () => ({ events: 2 })), []]],
    ['exactly the cap', [[{ events: 500 }, { events: 500 }], [{ events: 4 }]]],
    ['one under the cap', [[{ events: 500 }, { events: 499 }], []]],
    ['the cap in the middle of a batch', [[{ events: 900 }, { events: 300 }, { events: 9 }], []]],
    // The second account was read after the cap was reached: it must not look complete.
    ['an account after the cap', [[{ events: 1200 }], [{ events: 4 }, { events: 0 }]]],
    ['an account after the cap that fails', [[{ events: 1000 }], [{ events: 4, fail: 500 }]]],
  ]

  test.each(cases)('answers like a one-by-one read: %s', async (_name, byAccount) => {
    expect((await read(byAccount, () => 0)).answer).toEqual(oneByOne(byAccount))
  })

  test('answers like a one-by-one read in 150 generated cases', async () => {
    const random = seeded(7)
    const pick = <T>(items: T[]) => items[Math.floor(random() * items.length)]!
    let capped = 0

    for (let round = 0; round < 150; round++) {
      const sizes = round % 2 ? [0, 1, 20, 249, 250, 251, 400, 1000, 1200] : [0, 1, 3, 20, 40]
      const byAccount = accounts.map(() =>
        Array.from({ length: Math.floor(random() * 24) }, () => ({
          events: pick(sizes),
          fail: pick([undefined, undefined, undefined, undefined, 403, 500]),
        })),
      )
      const expected = oneByOne(byAccount)

      if (expected.ids.length === model.MAX_EVENTS) capped += 1
      expect((await read(byAccount, () => random() * 2)).answer).toEqual(expected)
    }
    expect(capped).toBeGreaterThan(20)
    expect(capped).toBeLessThan(130)
  }, 30_000)
})
