import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import * as policy from '../connection-policy-store'

import * as agentAuth from './agent-auth'
import * as agentMcp from './agent-mcp'
import * as availability from './availability'
import { createEventFor, deleteEventFor, updateEventFor } from './event-changes'
import { eventsFor, sourcesFor } from './events'
import * as model from './events-model'
import * as feeds from './feeds/feeds'
import * as tokens from './tokens'
import { CALENDAR_TOOLS, calendarToolModule } from './tools'

import type { CalendarActor, Owner } from './events-model'
import type { GoogleCalendarConnection } from './store'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const owner: Owner = { userId: 'person', teamId: 'team', membership: 1 }
const bot = { kind: 'bot', botId: 'bot' } satisfies CalendarActor
const person = { kind: 'person' } satisfies CalendarActor
const consent = {
  phase: 'active',
  stateHash: 'original-consent',
  clientId: 'fixture-client',
  grant: { v: 1, alg: 'A256GCM', keyId: 'fixture', iv: '', authTag: '', ciphertext: '' },
} as const
const connection: GoogleCalendarConnection = {
  ...owner,
  _id: new ObjectId(),
  email: 'account@example.test',
  subject: 'fixture-account',
  label: 'Calendar',
  generation: 1,
  status: 'active',
  scopes: [],
  agent: consent,
  hiddenCalendarIds: ['hidden'],
  createdAt: new Date(0),
  updatedAt: new Date(0),
}
const denied = { ...connection, _id: new ObjectId() }
const window = { from: '2026-12-01T00:00:00.000Z', to: '2026-12-02T00:00:00.000Z' }
const agentBearer = 'fixture-agent'
const manualBearer = 'fixture-manual'
const yes = () => Promise.resolve(true)

describe('the opt-in Bot calendar path', () => {
  let mode: ReturnType<typeof spyOn<typeof agentAuth, 'agentCalendarEnabled'>>
  let manual: ReturnType<typeof spyOn<typeof tokens, 'accessTokenFor'>>
  let agentToken: ReturnType<typeof spyOn<typeof agentAuth, 'agentAccessTokenFor'>>
  let list: ReturnType<typeof spyOn<typeof agentMcp, 'listCalendars'>>
  let read: ReturnType<typeof spyOn<typeof agentMcp, 'listEvents'>>
  let check: ReturnType<typeof spyOn<typeof policy, 'enforceConfiguredConnectionPolicy'>>
  let account: ReturnType<typeof spyOn<typeof model, 'account'>>
  let available: ReturnType<typeof spyOn<typeof availability, 'googleCalendarAvailable'>>
  let restore: { mockRestore(): void }[]

  beforeEach(() => {
    mode = spyOn(agentAuth, 'agentCalendarEnabled').mockReturnValue(true)
    manual = spyOn(tokens, 'accessTokenFor').mockResolvedValue(manualBearer)
    agentToken = spyOn(agentAuth, 'agentAccessTokenFor').mockResolvedValue(agentBearer)
    list = spyOn(agentMcp, 'listCalendars').mockResolvedValue([
      { id: 'visible', summary: 'Visible' },
      { id: 'hidden', summary: 'Hidden' },
      { id: 'primary', summary: 'Alias' },
    ])
    read = spyOn(agentMcp, 'listEvents').mockResolvedValue({
      items: [{ id: 'event', summary: 'Event' }],
      truncated: false,
    })
    check = spyOn(policy, 'enforceConfiguredConnectionPolicy').mockImplementation((pair) => {
      if (pair.connection === `google-calendar:${denied._id.toHexString()}`)
        return Promise.reject(new Error('denied'))

      return Promise.resolve(true)
    })
    account = spyOn(model, 'account').mockResolvedValue(connection)
    available = spyOn(availability, 'googleCalendarAvailable').mockReturnValue(false)
    restore = [
      mode,
      manual,
      agentToken,
      list,
      read,
      check,
      account,
      spyOn(model, 'accountsOf').mockResolvedValue([connection, denied]),
      available,
      spyOn(feeds, 'feedEvents').mockResolvedValue({ events: [], sources: [] }),
      spyOn(feeds, 'feedsAvailable').mockReturnValue(false),
    ]
  })

  afterEach(() => {
    for (const spy of restore) spy.mockRestore()
  })

  test('reads with only the agent grant and never queries a hidden, aliased or denied calendar', async () => {
    const output = await eventsFor(owner, window, bot)

    expect(output.events).toEqual([expect.objectContaining({ id: 'event', canEdit: false })])
    expect(output.sources).toEqual([
      { kind: 'google', id: connection._id.toHexString(), name: 'Calendar', status: 'partial' },
    ])
    expect(agentToken).toHaveBeenCalledTimes(1)
    expect(agentToken.mock.calls[0]?.[0]).toEqual(connection)
    expect(list.mock.calls.map(([bearer]) => bearer)).toEqual([agentBearer])
    expect(read.mock.calls.map(([bearer, calendarId]) => [bearer, calendarId])).toEqual([
      [agentBearer, 'visible'],
    ])
    expect(check.mock.calls.map(([pair, action]) => [pair.connection, action?.effects])).toEqual([
      [`google-calendar:${connection._id.toHexString()}`, ['read']],
      [`google-calendar:${denied._id.toHexString()}`, ['read']],
    ])
    expect(manual).not.toHaveBeenCalled()
    expect(await sourcesFor(owner, bot)).toEqual([
      {
        accountId: connection._id.toHexString(),
        name: 'Calendar (account@example.test)',
        status: 'ok',
        calendars: [{ id: 'visible', name: 'Visible', readOnly: true }],
      },
    ])
  })

  test('missing agent grants or failed official reads never fall back to the manual grant', async () => {
    agentToken.mockRejectedValueOnce(new Error('no agent grant'))

    expect(await eventsFor(owner, window, bot)).toMatchObject({
      events: [],
      sources: [{ status: 'unavailable' }],
    })
    expect(list).not.toHaveBeenCalled()
    read.mockRejectedValueOnce(new Error('official read failed'))
    expect(await eventsFor(owner, window, bot)).toMatchObject({
      events: [],
      sources: [{ status: 'partial' }],
    })
    expect(manual).not.toHaveBeenCalled()
  })

  test('offers no Bot write tool and blocks any legacy caller before it opens an account', async () => {
    const mod = calendarToolModule()
    const ctx = { ...owner, sessionId: 'bot', locale: 'en' } satisfies PreviewToolContext
    const target = { accountId: connection._id.toHexString(), calendarId: 'visible', eventId: 'e' }

    expect(mod.definitions.map((definition) => (definition as { name: string }).name)).toEqual([
      CALENDAR_TOOLS.sources,
      CALENDAR_TOOLS.events,
    ])
    expect(Object.keys(mod.handlers(ctx))).toEqual([CALENDAR_TOOLS.sources, CALENDAR_TOOLS.events])
    await expect(
      createEventFor(
        owner,
        target,
        { ...window, title: 'Event', start: window.from, end: window.to },
        bot,
      ),
    ).rejects.toMatchObject({ code: 'google_calendar_read_only' })
    await expect(updateEventFor(owner, target, {}, bot)).rejects.toMatchObject({
      code: 'google_calendar_read_only',
    })
    await expect(deleteEventFor(owner, target, bot)).rejects.toMatchObject({
      code: 'google_calendar_read_only',
    })
    expect(account).not.toHaveBeenCalled()
    expect(manual).not.toHaveBeenCalled()
    expect(agentToken).not.toHaveBeenCalled()
  })

  test('people still use REST when opted in and Bots use unchanged REST when opted out', async () => {
    available.mockReturnValue(true)
    const fetch = (url: string, init: RequestInit) => {
      expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${manualBearer}`)

      return Promise.resolve(
        Response.json(
          url.includes('/calendarList')
            ? { items: [{ id: 'hidden', primary: true, accessRole: 'owner' }] }
            : { items: [{ id: 'manual-event' }] },
        ),
      )
    }

    expect(await eventsFor(owner, window, person, { fetch })).toMatchObject({
      events: [
        { id: 'manual-event', accountId: connection._id.toHexString(), canEdit: true },
        { id: 'manual-event', accountId: denied._id.toHexString(), canEdit: true },
      ],
    })
    mode.mockReturnValue(false)
    expect(await eventsFor(owner, window, bot, { fetch })).toMatchObject({
      events: [],
      sources: [{ status: 'complete' }],
    })
    expect(manual).toHaveBeenCalled()
    expect(agentToken).not.toHaveBeenCalled()
  })

  test('confirmation is scoped to the compatible direct turn and rechecks the person and membership', async () => {
    const humanTurn = mock(yes)
    const membership = mock(() => Promise.resolve(owner.membership))
    const ctx = {
      ...owner,
      sessionId: bot.botId,
      turnKey: 'turn',
      turnOrigin: 'user',
      locale: 'pt-BR',
    } satisfies PreviewToolContext
    const tools = calendarToolModule({
      enabled: () => true,
      direct: {
        conversation: () => Promise.resolve({ ...ctx, avatar: '05-rembrandt' }),
        humanTurn,
        chatTurn: () => Promise.resolve(false),
        member: yes,
      },
      membership,
      calendar: {},
    })

    await tools.handlers(ctx).calendar_sources!({})
    expect(list.mock.calls[0]?.[2]).toBeUndefined()

    await tools.handlers({ ...ctx, localTools: true, uiCatalog: ['callout@1'] }).calendar_sources!(
      {},
    )
    const confirmation = list.mock.calls[1]?.[2]

    expect(confirmation).toMatchObject({
      teamId: owner.teamId,
      userId: owner.userId,
      sessionId: bot.botId,
      locale: 'pt-BR',
    })
    await expect(confirmation?.reauthorize()).resolves.toBe(agentBearer)
    humanTurn.mockResolvedValueOnce(false)
    await expect(confirmation?.reauthorize()).rejects.toThrow()
    membership.mockResolvedValueOnce(owner.membership + 1)
    await expect(confirmation?.reauthorize()).rejects.toThrow()
    expect(account).toHaveBeenCalledTimes(1)
    expect(account).toHaveBeenCalledWith(owner, connection._id.toHexString())
  })

  test('continuation fails closed if the account policy or calendar visibility changed', async () => {
    const deps = { confirmRead: { ...owner, sessionId: bot.botId, locale: 'en', sameTurn: yes } }

    await eventsFor(owner, window, bot, deps)
    const confirmation = read.mock.calls[0]?.[4]

    check.mockRejectedValueOnce(new Error('no longer allowed'))
    await expect(confirmation?.reauthorize()).rejects.toThrow('no longer allowed')
    account.mockResolvedValueOnce({ ...connection, hiddenCalendarIds: ['visible'] })
    await expect(confirmation?.reauthorize()).rejects.toMatchObject({
      code: 'google_calendar_not_found',
    })
    account.mockResolvedValueOnce({ ...connection, subject: 'different' })
    await expect(confirmation?.reauthorize()).rejects.toMatchObject({
      code: 'google_calendar_not_found',
    })
    expect(agentToken).toHaveBeenCalledTimes(1)
    expect(manual).not.toHaveBeenCalled()
  })

  test('a confirmation for one consent cannot use its replacement or a closed grant', async () => {
    const deps = { confirmRead: { ...owner, sessionId: bot.botId, locale: 'en', sameTurn: yes } }

    await eventsFor(owner, window, bot, deps)
    const confirmation = read.mock.calls[0]?.[4]

    account.mockResolvedValueOnce({
      ...connection,
      agent: { ...consent, stateHash: 'replacement-consent' },
    })
    await expect(confirmation?.reauthorize()).rejects.toMatchObject({
      code: 'google_calendar_not_found',
    })
    account.mockResolvedValueOnce({
      ...connection,
      agent: { ...consent, phase: 'closing', nextAt: new Date(0), attempts: 0 },
    })
    await expect(confirmation?.reauthorize()).rejects.toMatchObject({
      code: 'google_calendar_not_found',
    })
    expect(agentToken).toHaveBeenCalledTimes(1)
    expect(manual).not.toHaveBeenCalled()
  })
})
