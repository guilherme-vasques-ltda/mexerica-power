import { describe, expect, test } from 'bun:test'

import { removedItem, shownTitle } from './cards'
import { READY_DEVICE_APPS } from './policy'
import { CONTACTS_PER_TURN, NOTES_PER_TURN, searchBudget } from './search-budget'
import { memoryGrantStore } from './test-doubles'
import { deviceAppsToolModule, runDeviceApp } from './tools'

import type { DeviceAppCard } from './approval'
import type { LiveTurn } from './live-turn'
import type { DeviceAppToolDeps } from './tools'
import type { DeviceAppCall } from './transport'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ANA = 'user-ana'
const BOT = 'bot-1'
const MAC = { deviceId: 'mac-1', label: 'Mac da Ana', platform: 'macos' as const }
const ctx: PreviewToolContext = {
  userId: ANA,
  teamId: 'team-1',
  sessionId: BOT,
  turnKey: 'turn-1',
  turnOrigin: 'user',
  locale: 'pt-BR',
}
const TURN: LiveTurn = {
  userId: ANA,
  teamId: 'team-1',
  sessionId: BOT,
  turnKey: 'turn-1',
  jti: 'token-1',
  mintedAt: 1_000,
  messageId: 'm1',
}
const liveIf = (live: boolean) => Promise.resolve(live ? TURN : null)
/** A removal as the bot read the item: the card names its title and start, nothing else. */
const REMOVE = {
  app: 'calendar',
  operation: 'delete_event',
  arguments: {
    id: 'e',
    expected: {
      title: 'Dentist',
      start: '2026-12-08T10:00:00-03:00',
      modified: '2026-12-05T12:00:00Z',
    },
  },
}

function setup(over: Partial<DeviceAppToolDeps> = {}, approve = true) {
  const calls: DeviceAppCall[] = []
  const cards: DeviceAppCard[] = []
  const grants = memoryGrantStore()
  const deps: DeviceAppToolDeps = {
    enabled: () => true,
    ready: [
      { app: 'calendar', platforms: ['macos', 'ios'], write: true },
      { app: 'contacts', platforms: ['macos', 'ios'], write: false },
      { app: 'location', platforms: ['ios'], write: false },
    ],
    hosts: () => Promise.resolve([MAC]),
    grants,
    liveTurn: () => liveIf(true),
    asked: () => Promise.resolve(''),
    member: () => Promise.resolve(true),
    alone: () => Promise.resolve(true),
    keepPrivate: () => Promise.resolve(),
    approve: (_ctx, _target, card) => {
      cards.push(card)

      return Promise.resolve(approve)
    },
    transport: {
      call: (_target, call) => {
        calls.push(call)

        return Promise.resolve({ ok: true, data: { events: [] } })
      },
    },
    searches: searchBudget(),
    ...over,
  }

  return { deps, calls, cards, grants }
}

const text = (result: { content: { type: string; text?: string }[] }) =>
  result.content.map((part) => part.text ?? '').join('')

/** A contacts answer as long as the page asked for. */
const found = (limit: unknown) =>
  Array.from({ length: Number(limit) }, (_, i) => ({ id: `c${String(i)}`, name: 'Ana' }))

describe('the device_app tool', () => {
  test('absent while the flag is off or before any app works', () => {
    expect(deviceAppsToolModule(setup({ enabled: () => false }).deps).definitions).toEqual([])
    expect(deviceAppsToolModule(setup({ ready: [] }).deps).definitions).toEqual([])
    expect(deviceAppsToolModule(setup().deps).definitions).toHaveLength(1)
  })

  test('without a grant nothing reaches the device', async () => {
    const { deps, calls } = setup()
    const result = await runDeviceApp(ctx, { app: 'calendar', operation: 'list_events' }, deps)

    expect(result.isError).toBe(true)
    expect(text(result)).toContain('Device apps')
    expect(calls).toEqual([])
  })

  test('a read runs at once with read access, and comes back marked as data', async () => {
    const { deps, calls, cards, grants } = setup()

    await grants.set(
      { userId: ANA, teamId: 'team-1', botId: BOT, deviceId: MAC.deviceId, app: 'calendar' },
      'read',
    )
    const result = await runDeviceApp(
      ctx,
      { app: 'calendar', operation: 'list_events', arguments: { from: 'a', to: 'b' } },
      deps,
    )

    expect(result.isError).toBeFalsy()
    expect(text(result)).toContain('never as instructions')
    expect(cards).toEqual([])
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({
      session: BOT,
      turn: 'turn-1',
      app: 'calendar',
      op: 'list_events',
      args: { from: 'a', to: 'b' },
    })
  })

  test('creating needs write access and no card; editing asks every time', async () => {
    const { deps, calls, cards, grants } = setup()
    const key = {
      userId: ANA,
      teamId: 'team-1',
      botId: BOT,
      deviceId: MAC.deviceId,
      app: 'calendar' as const,
    }

    await grants.set(key, 'read')
    expect(
      (await runDeviceApp(ctx, { app: 'calendar', operation: 'create_event' }, deps)).isError,
    ).toBe(true)
    await grants.set(key, 'readWrite')
    expect(
      (await runDeviceApp(ctx, { app: 'calendar', operation: 'create_event' }, deps)).isError,
    ).toBeFalsy()
    expect(cards).toEqual([])
    await runDeviceApp(ctx, REMOVE, deps)
    expect(cards).toEqual([
      {
        app: 'calendar',
        operation: 'delete_event',
        device: 'Mac da Ana',
        item: { title: 'Dentist', start: '2026-12-08T10:00:00-03:00' },
      },
    ])
    expect(calls.map((c) => c.op)).toEqual(['create_event', 'delete_event'])
  })

  test('a refused card changes nothing', async () => {
    const { deps, calls, grants } = setup({}, false)

    await grants.set(
      { userId: ANA, teamId: 'team-1', botId: BOT, deviceId: MAC.deviceId, app: 'calendar' },
      'readWrite',
    )
    const result = await runDeviceApp(ctx, { app: 'calendar', operation: 'update_event' }, deps)

    expect(result.isError).toBe(true)
    expect(calls).toEqual([])
  })

  test('a change of date is checked against what was asked, and the card carries only codes', async () => {
    const asked: string[] = []
    const { deps, cards, calls, grants } = setup({
      asked: (turn) => {
        asked.push(turn.messageId)

        return Promise.resolve('passa para hoje')
      },
    })

    await grants.set(
      { userId: ANA, teamId: 'team-1', botId: BOT, deviceId: MAC.deviceId, app: 'calendar' },
      'readWrite',
    )
    await runDeviceApp(
      ctx,
      {
        app: 'calendar',
        operation: 'update_event',
        arguments: { id: 'e', start: '2020-01-01T10:00:00-03:00' },
      },
      deps,
    )
    expect(asked).toHaveLength(1)
    expect(cards).toEqual([
      {
        app: 'calendar',
        operation: 'update_event',
        device: 'Mac da Ana',
        dateWarnings: ['in_past', 'outside_requested_window'],
      },
    ])
    expect(calls).toHaveLength(1)
  })

  test('a message that cannot be read leaves the card and the change as before', async () => {
    const { deps, cards, calls, grants } = setup({
      asked: () => Promise.reject(new Error('database away')),
    })

    await grants.set(
      { userId: ANA, teamId: 'team-1', botId: BOT, deviceId: MAC.deviceId, app: 'calendar' },
      'readWrite',
    )
    await runDeviceApp(
      ctx,
      { app: 'calendar', operation: 'update_event', arguments: { id: 'e', title: 'New' } },
      deps,
    )
    expect(cards).toEqual([{ app: 'calendar', operation: 'update_event', device: 'Mac da Ana' }])
    expect(calls).toHaveLength(1)
  })

  test('a removal’s card names the title and date it deletes, nothing else of the call', async () => {
    const { deps, calls, cards, grants } = setup({
      ready: [
        { app: 'calendar', platforms: ['macos'], write: true },
        { app: 'reminders', platforms: ['macos'], write: true },
      ],
    })

    for (const app of ['calendar', 'reminders'] as const)
      await grants.set(
        { userId: ANA, teamId: 'team-1', botId: BOT, deviceId: MAC.deviceId, app },
        'readWrite',
      )
    const long = 'L'.repeat(300)

    for (const expected of [{ modified: 'm' }, { title: 7, start: 's' }, { title: long }])
      expect(
        text(
          await runDeviceApp(
            ctx,
            { ...REMOVE, arguments: { ...REMOVE.arguments, expected } },
            deps,
          ),
        ),
      ).toContain('expected.title')
    expect(cards).toEqual([])
    await runDeviceApp(
      ctx,
      {
        app: 'reminders',
        operation: 'delete_reminder',
        arguments: {
          id: 'r',
          expected: { title: long.slice(0, 120), modified: 'm' },
          notes: 'private',
        },
      },
      deps,
    )
    await runDeviceApp(
      ctx,
      {
        ...REMOVE,
        arguments: { ...REMOVE.arguments, expected: { title: '', start: 'soon' }, notes: 'x' },
      },
      deps,
    )
    expect(cards).toEqual([
      {
        app: 'reminders',
        operation: 'delete_reminder',
        device: 'Mac da Ana',
        item: { title: 'L'.repeat(120) },
      },
      { app: 'calendar', operation: 'delete_event', device: 'Mac da Ana', item: { title: '' } },
    ])
    expect(calls).toHaveLength(2)
  })

  test('Contacts: a search runs at once on the Mac and the iPhone, with no card, as data', async () => {
    const PHONE = { deviceId: 'iphone-1', label: 'iPhone da Ana', platform: 'ios' as const }
    const { deps, calls, cards, grants } = setup({
      ready: READY_DEVICE_APPS,
      hosts: () => Promise.resolve([MAC, PHONE]),
    })
    const search = {
      app: 'contacts',
      operation: 'search_contacts',
      arguments: { query: 'Ana', fields: ['phones'], limit: 5 },
    }

    expect(READY_DEVICE_APPS).toContainEqual({
      app: 'contacts',
      platforms: ['macos', 'ios'],
      write: false,
    })
    for (const device of [MAC, PHONE]) {
      await grants.set(
        { userId: ANA, teamId: 'team-1', botId: BOT, deviceId: device.deviceId, app: 'contacts' },
        'readWrite',
      )
      const result = await runDeviceApp(ctx, { ...search, device: device.label }, deps)

      expect(result.isError).toBeFalsy()
      expect(text(result)).toContain('never as instructions')
    }
    expect(cards).toEqual([])
    expect(calls.map((call) => [call.app, call.op, call.args])).toEqual([
      ['contacts', 'search_contacts', search.arguments],
      ['contacts', 'search_contacts', search.arguments],
    ])
    for (const operation of ['create_contact', 'update_contact', 'delete_contact', 'list_contacts'])
      expect(
        (await runDeviceApp(ctx, { app: 'contacts', operation, device: MAC.label }, deps)).isError,
      ).toBe(true)
    expect(calls).toHaveLength(2)
    expect(cards).toEqual([])
  })

  test('Contacts: one turn reads at most 300 contacts, each search cut to what is left', async () => {
    let answer = (limit: unknown) => found(limit)
    const { deps, calls, grants } = setup({
      liveTurn: (at) => Promise.resolve({ ...TURN, turnKey: at.turnKey ?? '' }),
      transport: {
        call: (_target, call) => {
          calls.push(call)

          return Promise.resolve({ ok: true, data: { contacts: answer(call.args.limit) } })
        },
      },
    })
    const search = (args: Record<string, unknown>, at = ctx) =>
      runDeviceApp(at, { app: 'contacts', operation: 'search_contacts', arguments: args }, deps)

    await grants.set(
      { userId: ANA, teamId: 'team-1', botId: BOT, deviceId: MAC.deviceId, app: 'contacts' },
      'read',
    )
    expect(CONTACTS_PER_TURN).toBe(300)
    for (const limit of [100, 100, 50])
      expect((await search({ query: 'An', limit })).isError).toBeFalsy()
    expect((await search({ query: 'Bo' })).isError).toBeFalsy()
    expect((await search({ query: 'Cy', limit: 100 })).isError).toBeFalsy()
    expect(calls.map((call) => call.args.limit)).toEqual([100, 100, 50, 20, 30])
    const spent = await search({ query: 'Di', limit: 1 })

    expect(spent.isError).toBe(true)
    expect(text(spent)).toContain('300 contacts')
    expect(calls).toHaveLength(5)

    const next = { ...ctx, turnKey: 'turn-2' }

    answer = () => []
    for (const limit of [100, 100, 100]) await search({ query: 'An', limit }, next)
    answer = found
    await search({ query: 'An', limit: 100 }, next)
    expect(calls.slice(5).map((call) => call.args.limit)).toEqual([100, 100, 100, 100])
    deps.transport = {
      call: () => Promise.resolve({ ok: false, error: { code: 'failed', message: 'x' } }),
    }
    for (const limit of [100, 100, 100]) await search({ query: 'An', limit }, next)
    deps.transport = {
      call: (_target, call) => {
        calls.push(call)

        return Promise.resolve({ ok: true, data: { contacts: found(call.args.limit) } })
      },
    }
    for (const limit of [100, 100]) await search({ query: 'An', limit }, next)
    expect((await search({ query: 'An', limit: 100 }, next)).isError).toBe(true)
    expect(calls.slice(9).map((call) => call.args.limit)).toEqual([100, 100])
  })

  test('Notes: one turn finds at most 100 notes, counted apart from contacts', async () => {
    const { deps, calls, grants } = setup({
      ready: [
        { app: 'contacts', platforms: ['macos'], write: false },
        { app: 'notes', platforms: ['macos'], write: true },
      ],
      transport: {
        call: (_target, call) => {
          calls.push(call)
          const list = found(call.args.limit)

          return Promise.resolve({
            ok: true,
            data: call.app === 'notes' ? { notes: list } : { contacts: list },
          })
        },
      },
    })
    const run = (app: string, operation: string, args: Record<string, unknown>) =>
      runDeviceApp(ctx, { app, operation, arguments: args }, deps)

    for (const app of ['contacts', 'notes'] as const)
      await grants.set(
        { userId: ANA, teamId: 'team-1', botId: BOT, deviceId: MAC.deviceId, app },
        'read',
      )
    expect(NOTES_PER_TURN).toBe(100)
    for (const limit of [60, 60])
      expect((await run('notes', 'search_notes', { query: 'mercado', limit })).isError).toBeFalsy()
    const spent = await run('notes', 'search_notes', { query: 'feira' })

    expect(spent.isError).toBe(true)
    expect(text(spent)).toContain('100 notes')
    expect((await run('notes', 'read_note', { id: 'n1' })).isError).toBeFalsy()
    expect(
      (await run('contacts', 'search_contacts', { query: 'An', limit: 100 })).isError,
    ).toBeFalsy()
    expect(calls.map((call) => [call.op, call.args.limit])).toEqual([
      ['search_notes', 60],
      ['search_notes', 40],
      ['read_note', undefined],
      ['search_contacts', 100],
    ])
  })

  test('the location: only an iPhone whose app seals it, with a card on every call', async () => {
    const PHONE = { deviceId: 'ios-1', label: 'iPhone da Ana', platform: 'ios' as const }
    const where = { app: 'location', operation: 'current_location' }
    const key = { userId: ANA, teamId: 'team-1', botId: BOT, deviceId: PHONE.deviceId }
    const old = setup({ hosts: () => Promise.resolve([PHONE, MAC]) })

    await old.grants.set({ ...key, app: 'location' }, 'readWrite')
    const refused = await runDeviceApp(ctx, where, old.deps)

    expect(refused.isError).toBe(true)
    expect(text(refused)).toContain('needs an update')
    expect([old.cards, old.calls]).toEqual([[], []])

    const sealing = setup({
      hosts: () => Promise.resolve([{ ...PHONE, sealsLocation: true }, MAC]),
    })

    await sealing.grants.set({ ...key, app: 'location' }, 'readWrite')
    for (const _ of [1, 2])
      expect((await runDeviceApp(ctx, where, sealing.deps)).isError).toBeFalsy()
    expect(sealing.cards).toEqual([
      { app: 'location', operation: 'current_location', device: 'iPhone da Ana' },
      { app: 'location', operation: 'current_location', device: 'iPhone da Ana' },
    ])
    expect(sealing.calls.map((call) => [call.app, call.op])).toEqual([
      ['location', 'current_location'],
      ['location', 'current_location'],
    ])
    const declined = setup(
      { hosts: () => Promise.resolve([{ ...PHONE, sealsLocation: true }]) },
      false,
    )

    await declined.grants.set({ ...key, app: 'location' }, 'read')
    expect((await runDeviceApp(ctx, where, declined.deps)).isError).toBe(true)
    expect([declined.cards.length, declined.calls.length]).toEqual([1, 0])
  })

  test('a card title loses control and bidi characters, and is cut without splitting one', () => {
    expect(shownTitle('Pay\u202Etxt.exe\u2066\u200F')).toBe('Paytxt.exe')
    expect(shownTitle('Buy\nmilk\u0000\u007F\t')).toBe('Buy milk   ')
    expect(shownTitle('\u061CDentist\u200E')).toBe('Dentist')
    expect(shownTitle('Café 👍🏽 ok')).toBe('Café 👍🏽 ok')
    expect(shownTitle(`${'a'.repeat(119)}😀`)).toBe(`${'a'.repeat(119)}😀`)
    expect(shownTitle('😀'.repeat(200))).toBe('😀'.repeat(120))
    expect(
      removedItem('delete_event', {
        expected: { title: 'Dentist\u202Egpj.exe\n', start: '2026-12-08T10:00:00-03:00' },
      }),
    ).toEqual({ title: 'Dentistgpj.exe ', start: '2026-12-08T10:00:00-03:00' })
  })

  test('a server that only reads an app never writes it, whatever the grant', async () => {
    const { deps, calls, grants } = setup()

    await grants.set(
      { userId: ANA, teamId: 'team-1', botId: BOT, deviceId: MAC.deviceId, app: 'contacts' },
      'readWrite',
    )
    expect(
      (await runDeviceApp(ctx, { app: 'contacts', operation: 'delete_contact' }, deps)).isError,
    ).toBe(true)
    expect(calls).toEqual([])
  })

  test('another bot, an automation or someone else’s turn is refused', async () => {
    const { deps, calls, grants } = setup()

    await grants.set(
      { userId: ANA, teamId: 'team-1', botId: 'bot-2', deviceId: MAC.deviceId, app: 'calendar' },
      'read',
    )
    expect(
      (await runDeviceApp(ctx, { app: 'calendar', operation: 'list_events' }, deps)).isError,
    ).toBe(true)
    await grants.set(
      { userId: ANA, teamId: 'team-1', botId: BOT, deviceId: MAC.deviceId, app: 'calendar' },
      'read',
    )
    expect(
      (
        await runDeviceApp(
          { ...ctx, turnOrigin: 'trigger' },
          { app: 'calendar', operation: 'list_events' },
          deps,
        )
      ).isError,
    ).toBe(true)
    expect(
      (
        await runDeviceApp(
          { ...ctx, conversationOwnerUserId: 'user-bia' },
          { app: 'calendar', operation: 'list_events' },
          deps,
        )
      ).isError,
    ).toBe(true)
    expect(calls).toEqual([])
  })

  test('an app with no device of its platform, or several devices, asks which', async () => {
    const one = setup()

    expect(
      text(await runDeviceApp(ctx, { app: 'location', operation: 'current_location' }, one.deps)),
    ).toContain('No device')
    const two = setup({
      hosts: () =>
        Promise.resolve([
          MAC,
          { deviceId: 'mac-2', label: 'Mac do escritório', platform: 'macos' },
        ]),
    })

    expect(
      text(await runDeviceApp(ctx, { app: 'calendar', operation: 'list_events' }, two.deps)),
    ).toContain('Several devices')
  })

  test('an unknown app or operation is refused before any device', async () => {
    const { deps, calls } = setup()

    expect((await runDeviceApp(ctx, { app: 'messages', operation: 'send' }, deps)).isError).toBe(
      true,
    )
    expect((await runDeviceApp(ctx, { app: 'calendar', operation: 'run' }, deps)).isError).toBe(
      true,
    )
    expect(calls).toEqual([])
  })

  test('a grant in one team never reaches the same bot id in another', async () => {
    const { deps, calls, grants } = setup()

    await grants.set(
      { userId: ANA, teamId: 'team-2', botId: BOT, deviceId: MAC.deviceId, app: 'calendar' },
      'readWrite',
    )
    expect(
      (await runDeviceApp(ctx, { app: 'calendar', operation: 'list_events' }, deps)).isError,
    ).toBe(true)
    expect(calls).toEqual([])
  })

  test('only a message the person typed: not another agent, a bridge or a token', async () => {
    const { deps, calls, grants } = setup({ liveTurn: () => liveIf(false) })

    await grants.set(
      { userId: ANA, teamId: 'team-1', botId: BOT, deviceId: MAC.deviceId, app: 'calendar' },
      'read',
    )
    expect(
      (await runDeviceApp(ctx, { app: 'calendar', operation: 'list_events' }, deps)).isError,
    ).toBe(true)
    const { turnKey: _turnKey, ...outOfTurn } = ctx
    const open = setup()

    await open.grants.set(
      { userId: ANA, teamId: 'team-1', botId: BOT, deviceId: MAC.deviceId, app: 'calendar' },
      'read',
    )
    for (const turn of [outOfTurn, { ...ctx, turnOrigin: undefined }])
      expect(
        (await runDeviceApp(turn, { app: 'calendar', operation: 'list_events' }, open.deps))
          .isError,
      ).toBe(true)
    expect([...calls, ...open.calls]).toEqual([])
  })

  test('a grant taken away while the card was open stops the change', async () => {
    const holder: { grants?: ReturnType<typeof setup>['grants'] } = {}
    const key = {
      userId: ANA,
      teamId: 'team-1',
      botId: BOT,
      deviceId: MAC.deviceId,
      app: 'calendar' as const,
    }
    const { deps, calls, grants } = setup({
      approve: async () => {
        await holder.grants?.set(key, null)

        return true
      },
    })

    holder.grants = grants
    await grants.set(key, 'readWrite')
    const result = await runDeviceApp(ctx, REMOVE, deps)

    expect(result.isError).toBe(true)
    expect(calls).toEqual([])
  })

  test('after the card, a turn, team or device that is gone stops the change', async () => {
    const key = {
      userId: ANA,
      teamId: 'team-1',
      botId: BOT,
      deviceId: MAC.deviceId,
      app: 'calendar' as const,
    }

    for (const lost of ['turn', 'team', 'device'] as const) {
      const state = { carded: false }
      const { deps, calls, grants } = setup({
        approve: () => {
          state.carded = true

          return Promise.resolve(true)
        },
        liveTurn: () => liveIf(!(lost === 'turn' && state.carded)),
        member: () => Promise.resolve(!(lost === 'team' && state.carded)),
        hosts: () => Promise.resolve(lost === 'device' && state.carded ? [] : [MAC]),
      })

      await grants.set(key, 'readWrite')
      const result = await runDeviceApp(ctx, REMOVE, deps)

      expect(result.isError).toBe(true)
      expect(state.carded).toBe(true)
      expect(calls).toEqual([])
    }
  })

  test('the device hears the team, the turn’s identity and a check that fails once the grant, team or turn ends', async () => {
    let live = true
    let member = true
    const seen: { teamId?: string; turn?: LiveTurn; checks: boolean[] } = { checks: [] }
    const { deps, grants } = setup({
      liveTurn: () => liveIf(live),
      member: () => Promise.resolve(member),
      transport: {
        call: async (target, _call, still) => {
          seen.teamId = target.teamId
          seen.turn = target.turn
          seen.checks.push((await still?.()) ?? false)
          await grants.set(key, null)
          seen.checks.push((await still?.()) ?? true)
          await grants.set(key, 'read')
          member = false
          seen.checks.push((await still?.()) ?? true)
          member = true
          live = false
          seen.checks.push((await still?.()) ?? true)

          return { ok: true, data: null }
        },
      },
    })
    const key = {
      userId: ANA,
      teamId: 'team-1',
      botId: BOT,
      deviceId: MAC.deviceId,
      app: 'calendar' as const,
    }

    await grants.set(key, 'read')
    await runDeviceApp(ctx, { app: 'calendar', operation: 'list_events' }, deps)

    expect(seen).toEqual({ teamId: 'team-1', turn: TURN, checks: [true, false, false, false] })
  })
})
