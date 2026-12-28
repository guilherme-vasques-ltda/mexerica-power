import { describe, expect, test } from 'bun:test'

import { BridgeError } from './bridge-wire'
import {
  admitsMessage,
  historyIntakeOf,
  intakeOf,
  reasonOf,
  receiveMessage,
  refusalOf,
  sweepInbox,
} from './inbox-intake'
import { chosenRetentionOf } from './settings'

import type { BridgeEvents } from './bridge-client'
import type { WhatsappNumber } from './numbers'

const number = (over: Partial<WhatsappNumber> = {}): WhatsappNumber => ({
  botId: 'bot1',
  teamId: 'team',
  ownerId: 'owner',
  state: 'connected',
  maskedNumber: null,
  pairedAt: null,
  pairingUntil: null,
  settings: {},
  risk: null,
  generation: 3,
  updatedAt: new Date(),
  ...over,
})

const event = (over: Partial<BridgeEvents['message.received']> = {}) => ({
  account: 'bot1',
  generation: 3,
  id: 'ABC123',
  chat: '5511987654321@s.whatsapp.net',
  sender: '5511987654321@s.whatsapp.net',
  fromMe: false,
  group: false,
  kind: 'text' as const,
  text: 'oi',
  timestamp: 1_700_000_000,
  ...over,
})

describe('WhatsApp inbox intake', () => {
  test('only a linked number of the same attempt takes messages; a bridge without attempts none', () => {
    expect(admitsMessage(number(), event())).toBe(true)
    expect(admitsMessage(number({ state: 'reconnecting' }), event())).toBe(true)
    expect(admitsMessage(number({ state: 'pairing' }), event())).toBe(false)
    expect(admitsMessage(number({ state: 'off' }), event())).toBe(false)
    expect(admitsMessage(null, event())).toBe(false)
    expect(admitsMessage(number(), event({ generation: 2 }))).toBe(false)
    expect(admitsMessage(number(), event({ generation: undefined }))).toBe(false)
  })

  test('groups only enter when the bot may answer groups', () => {
    const group = event({ chat: '120363000000000000@g.us', group: true })

    expect(admitsMessage(number(), group)).toBe(false)
    expect(admitsMessage(number({ settings: { power: 'reply-direct' } }), group)).toBe(false)
    expect(admitsMessage(number({ settings: { power: 'reply-groups' } }), group)).toBe(true)
    expect(
      admitsMessage(number({ settings: { power: 'reply-groups' } }), { ...group, group: false }),
    ).toBe(false)
  })

  test('a server that keeps groups stores them to read, but only reply-groups lets them wake the bot', async () => {
    const group = event({ chat: '120363000000000000@g.us', group: true })
    const asked: unknown[] = []
    const deps = (settings: WhatsappNumber['settings']) => ({
      keepGroups: true,
      numbers: { get: async () => number({ settings, replyTo: ['c1'] }) },
      inbox: {
        receive: async (_bot: string, _m: unknown, _now: Date, options?: { wake?: unknown }) => {
          asked.push(options?.wake ?? null)

          return true
        },
      },
    })

    expect(admitsMessage(number(), group, { keepGroups: true })).toBe(true)
    expect(await receiveMessage(deps({}), group)).toBe(true)
    await receiveMessage(deps({ wake: 'each-message', power: 'reply-direct' }), group)
    await receiveMessage(deps({ wake: 'each-message', power: 'reply-groups' }), group)
    expect(asked).toEqual([null, null, { generation: 3, mode: 'each-message', replyTo: ['c1'] }])
  })

  test('history never wakes nor fetches media, may land while pairing closes, and keeps the retention', async () => {
    const seen: unknown[] = []
    const offered: string[] = []
    const media = { type: 'audio', seconds: 3, bytes: 10, mimetype: 'audio/ogg' }
    const now = new Date('2026-12-07T12:00:00Z')
    const deps = (over: Partial<WhatsappNumber> = {}) => ({
      now: () => now,
      numbers: {
        get: async () =>
          number({ settings: { wake: 'each-message', power: 'reply-direct' }, ...over }),
      },
      inbox: {
        receive: async (_bot: string, _m: unknown, _now: Date, options?: object) => {
          seen.push(options && { ...options, stillLive: undefined })

          return true
        },
      },
      transcribe: async (_n: WhatsappNumber, received: BridgeEvents['message.received']) => {
        offered.push(received.id)
      },
    })
    const day = (days: number) => Math.floor(now.getTime() / 1000) - days * 86_400

    expect(await receiveMessage(deps(), event({ timestamp: day(2), media }), true)).toBe(true)
    expect(
      await receiveMessage(deps({ state: 'pairing' }), event({ timestamp: day(2) }), true),
    ).toBe(true)
    expect(await receiveMessage(deps({ state: 'pairing' }), event({ timestamp: day(2) }))).toBe(
      false,
    )
    expect(await receiveMessage(deps(), event({ timestamp: day(31) }), true)).toBe(false)
    expect(
      await receiveMessage(deps({ retentionDays: 90 }), event({ timestamp: day(31) }), true),
    ).toBe(true)
    expect(seen).toEqual([
      { generation: 3, history: true, stillLive: undefined },
      { generation: 3, history: true, stillLive: undefined },
      { generation: 3, history: true, stillLive: undefined },
    ])
    expect(offered).toEqual([])
  })

  test('a refused or failed message leaves a reason in the log, never its content', async () => {
    const logged: unknown[] = []
    const log = (name: string, fields?: Record<string, unknown>) => logged.push([name, fields])
    const failing = {
      log,
      numbers: { get: async () => number() },
      inbox: {
        receive: async () => {
          throw Object.assign(new Error('E11000 secret'), { code: 11000 })
        },
      },
    }

    expect(
      await receiveMessage(
        { ...failing, inbox: { receive: async () => true } },
        event({ generation: 2 }),
      ),
    ).toBe(false)
    intakeOf(failing)(event())
    historyIntakeOf(failing)(event({ timestamp: Math.floor(Date.now() / 1000) }))
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(logged).toEqual([
      ['whatsapp.intake_refused', { reason: 'other_attempt' }],
      ['whatsapp.intake_failed', { reason: 'code_11000' }],
      ['whatsapp.intake_failed', { reason: 'code_11000' }],
    ])
    expect(refusalOf(null, event())).toBe('not_linked')
    expect(refusalOf(number(), event({ chat: 'x@hosted' }))).toBe('bad_chat')
    expect(reasonOf(new BridgeError('bridge_unavailable', 'x'))).toBe('bridge_unavailable')
  })

  test('history is stored one message at a time, in the order it came', async () => {
    const order: string[] = []
    const all = Promise.withResolvers<void>()
    let open = 0
    const take = historyIntakeOf({
      numbers: { get: async () => number() },
      inbox: {
        receive: async (_bot: string, message: { id: string }) => {
          open++
          expect(open).toBe(1)
          await new Promise((resolve) => setTimeout(resolve, 2))
          order.push(message.id)
          open--
          if (order.length === 3) all.resolve()

          return true
        },
      },
    })

    for (const id of ['H1', 'H2', 'H3'])
      take(event({ id, timestamp: Math.floor(Date.now() / 1000) }))
    await all.promise
    expect(order).toEqual(['H1', 'H2', 'H3'])
  })

  test('only a stored audio or video from someone else is offered to transcription', async () => {
    const offered: string[] = []
    const media = { type: 'audio', seconds: 3, bytes: 10, mimetype: 'audio/ogg' }
    const intake = (stored: boolean) => ({
      numbers: { get: () => Promise.resolve(number()) },
      inbox: { receive: () => Promise.resolve(stored) },
      transcribe: (_number: WhatsappNumber, received: BridgeEvents['message.received']) => {
        offered.push(received.id)

        return Promise.reject(new Error('a failure here never loses the message'))
      },
    })

    expect(await receiveMessage(intake(true), event({ id: 'A1', kind: 'other', media }))).toBe(true)
    expect(await receiveMessage(intake(false), event({ id: 'A2', kind: 'other', media }))).toBe(
      false,
    )
    await receiveMessage(intake(true), event({ id: 'A3' }))
    await receiveMessage(intake(true), event({ id: 'A4', fromMe: true, media }))
    await receiveMessage(
      { ...intake(true), numbers: { get: () => Promise.resolve(number({ generation: 4 })) } },
      event({ id: 'A5', media }),
    )
    expect(offered).toEqual(['A1'])
  })

  test('media of a group the bot may not answer, or from history, never reaches its storage', async () => {
    const reached: string[] = []
    const media = { type: 'audio', seconds: 3, bytes: 10, mimetype: 'audio/ogg' }
    const intake = (settings: WhatsappNumber['settings'], over: Partial<WhatsappNumber> = {}) => ({
      numbers: { get: () => Promise.resolve(number({ settings, ...over })) },
      inbox: { receive: () => Promise.resolve(true) },
      transcribe: async (_n: WhatsappNumber, received: BridgeEvents['message.received']) => {
        reached.push(`transcribe ${received.id}`)
      },
      store: async (_n: WhatsappNumber, received: BridgeEvents['message.received']) => {
        reached.push(`store ${received.id}`)
      },
    })
    const group = { chat: '1203630@g.us', group: true, kind: 'other' as const, media }

    await receiveMessage(intake({}), event({ id: 'G1', ...group }))
    await receiveMessage(intake({ power: 'reply-direct' }), event({ id: 'G2', ...group }))
    await receiveMessage(intake({ power: 'reply-groups' }), event({ id: 'G3', ...group }))
    await receiveMessage(
      intake({ power: 'reply-groups' }, { botReadsHistory: true }),
      event({ id: 'H1', kind: 'other', media }),
      true,
    )
    expect(reached).toEqual(['transcribe G3', 'store G3'])
  })

  test('malformed addresses and ids are dropped', () => {
    expect(admitsMessage(number(), event({ chat: 'status@broadcast' }))).toBe(false)
    expect(admitsMessage(number(), event({ chat: 'x@evil.example' }))).toBe(false)
    expect(admitsMessage(number(), event({ id: '../../x' }))).toBe(false)
  })

  test('an admitted message reaches the inbox; without an inbox nothing happens', async () => {
    const received: string[] = []
    const deps = {
      numbers: { get: async () => number() },
      inbox: {
        receive: async (botId: string) => {
          received.push(botId)

          return true
        },
      },
    }

    expect(await receiveMessage(deps, event())).toBe(true)
    expect(await receiveMessage(deps, event({ generation: 1 }))).toBe(false)
    const live = { value: true }
    const checked: boolean[] = []
    const late = {
      numbers: {
        get: async () => (live.value ? number() : number({ state: 'off', generation: 4 })),
      },
      inbox: {
        receive: async (
          _bot: string,
          _m: unknown,
          _now: Date,
          options?: { stillLive?: () => Promise<boolean>; generation?: number },
        ) => {
          live.value = false
          checked.push(await options!.stillLive!())
          expect(options?.generation).toBe(3)

          return false
        },
      },
    }

    await receiveMessage(late, event())
    expect(checked).toEqual([false])
    intakeOf({ numbers: deps.numbers })(event())
    intakeOf(deps)(event())
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(received).toEqual(['bot1', 'bot1'])
  })

  test('a message asks to wake the bot as it arrives, with the attempt and mode of that moment', async () => {
    const asked: unknown[] = []
    const deps = (settings: WhatsappNumber['settings']) => ({
      numbers: { get: async () => number({ settings, replyTo: ['c1'] }) },
      inbox: {
        receive: async (_bot: string, _m: unknown, _now: Date, options?: { wake?: unknown }) => {
          asked.push(options?.wake ?? null)

          return true
        },
      },
    })

    await receiveMessage(deps({ power: 'reply-direct' }), event())
    await receiveMessage(deps({ wake: 'each-message' }), event())
    await receiveMessage(deps({ wake: 'each-message', power: 'reply-direct' }), event())
    await receiveMessage(deps({ wake: 'interval', power: 'reply-direct' }), event())
    // On demand or view only: nothing asks. Whether the contact counts is decided as it is stored.
    expect(asked).toEqual([
      null,
      null,
      { generation: 3, mode: 'each-message', replyTo: ['c1'] },
      { generation: 3, mode: 'interval', replyTo: ['c1'] },
    ])
  })

  test('the sweep cleans retired inboxes even with no number, then applies each retention', async () => {
    const calls: string[] = []
    const numbers = (rows: WhatsappNumber[]) => ({
      async *all() {
        yield* rows
      },
    })
    const inbox = {
      cleanRetired: async () => {
        calls.push('clean')
      },
      expire: async (botId: string, days: number) => {
        calls.push(`${botId}:${days}`)
        if (botId === 'bot1') throw new Error('down')
      },
    }

    await sweepInbox({ numbers: numbers([]), inbox }, new Date())
    expect(calls).toEqual(['clean'])
    calls.length = 0
    await sweepInbox(
      {
        numbers: numbers([number(), number({ botId: 'bot2', retentionDays: 7 })]),
        inbox: {
          ...inbox,
          cleanRetired: async () => {
            throw new Error('down')
          },
        },
      },
      new Date(),
    )
    expect(calls).toEqual(['bot1:30', 'bot2:7'])
    calls.length = 0
    await sweepInbox(
      { numbers: numbers([number(), number({ botId: 'bot2', retentionDays: 7 })]), inbox },
      new Date(),
      chosenRetentionOf,
    )
    expect(calls).toEqual(['clean', 'bot2:7'])
    await sweepInbox({ numbers: numbers([number()]) }, new Date())
  })
})
