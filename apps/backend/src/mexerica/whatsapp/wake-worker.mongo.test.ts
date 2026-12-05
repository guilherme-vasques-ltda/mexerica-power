import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'

import { inboxContacts, inboxMessages } from './inbox-docs'
import { DEFAULT_SETTINGS } from './settings'
import { wakeStates } from './wake-queue'
import { WAKE_SETTLE_MS, wakeBot } from './wake-worker'

import type { WhatsappNumber } from './numbers'
import type { WhatsappSettings } from './settings'
import type { WakeBatch, WakeDeps } from './wake-worker'

const hasMongo = Boolean(process.env.TEST_MONGODB_URI)
const bot = `wake_${randomBytes(6).toString('hex')}`
const inboxId = new ObjectId()
const t0 = new Date('2026-12-05T12:00:00Z')
const at = (seconds: number) => new Date(t0.getTime() + seconds * 1000)

let number: WhatsappNumber
let clock = t0
let dispatched: WakeBatch[] = []

const deps = (patch: Partial<WakeDeps> = {}): WakeDeps => ({
  numbers: {
    get: async () => number,
    async *all() {
      yield number
    },
  },
  liveInboxId: async () => inboxId,
  dispatch: async (batch) => {
    dispatched.push(batch)
  },
  now: () => clock,
  ...patch,
})

async function contact(patch: { marked?: boolean; group?: boolean; listed?: boolean } = {}) {
  const _id = new ObjectId()

  await inboxContacts().insertOne({
    _id,
    inboxId,
    botId: bot,
    key: randomBytes(4).toString('hex'),
    sealed: {} as never,
    group: patch.group ?? false,
    marked: patch.marked ?? true,
    readAt: null,
    lastAt: clock,
    touchedAt: clock,
    createdAt: clock,
  })
  if (patch.listed ?? true)
    number = { ...number, replyTo: [...(number.replyTo ?? []), _id.toHexString()] }

  return _id
}

async function message(contactId: ObjectId, receivedAt: Date, fromMe = false) {
  const _id = new ObjectId()

  await inboxMessages().insertOne({
    _id,
    inboxId,
    botId: bot,
    contactId,
    waId: randomBytes(6).toString('hex'),
    fromMe,
    kind: 'text',
    sealed: null,
    at: receivedAt,
    receivedAt,
  })

  return _id.toHexString()
}

/** Lets the clock pass the settle time, then looks once. */
async function look(seconds: number, patch?: Partial<WakeDeps>) {
  clock = at(seconds)

  return wakeBot(deps(patch), number)
}

const settings = (patch: Partial<WhatsappSettings>) => {
  number = { ...number, settings: { ...number.settings, ...patch } }
}

describe.skipIf(!hasMongo)('WhatsApp wakes with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await wakeStates().deleteMany({ _id: bot })
    await inboxContacts().deleteMany({ botId: bot })
    await inboxMessages().deleteMany({ botId: bot })
    await closeDb()
  })

  beforeEach(async () => {
    await wakeStates().deleteMany({ _id: bot })
    await inboxContacts().deleteMany({ botId: bot })
    await inboxMessages().deleteMany({ botId: bot })
    dispatched = []
    clock = t0
    number = {
      botId: bot,
      teamId: 'team',
      ownerId: 'owner',
      state: 'connected',
      maskedNumber: null,
      pairedAt: null,
      pairingUntil: null,
      settings: { ...DEFAULT_SETTINGS, wake: 'each-message', power: 'reply-direct' },
      risk: null,
      generation: 3,
      replyTo: [],
      updatedAt: t0,
    }
  })

  test('each message of a contact the bot may answer wakes it once, by reference only', async () => {
    const maria = await contact()

    await message(maria, at(-60))
    expect(await look(0)).toBe(false)
    // What arrived before the bot was first looked at never wakes it.
    expect(dispatched).toEqual([])
    const first = await message(maria, at(10))
    const second = await message(maria, at(11))

    expect(await look(11)).toBe(false)
    expect(await look(11 + WAKE_SETTLE_MS / 1000)).toBe(true)
    expect(dispatched).toEqual([
      {
        botId: bot,
        teamId: 'team',
        ownerId: 'owner',
        generation: 3,
        contactIds: [maria.toHexString()],
        messageIds: [first, second],
      },
    ])
    expect(await look(60)).toBe(false)
    expect(dispatched).toHaveLength(1)
  })

  test('only marked contacts on the number, groups only when allowed, never its own messages', async () => {
    await look(0)
    const unmarked = await contact({ marked: false })
    const unlisted = await contact({ listed: false })
    const group = await contact({ group: true })
    const listed = await contact()

    await message(unmarked, at(1))
    await message(unlisted, at(1))
    await message(group, at(1))
    await message(listed, at(1), true)
    expect(await look(30)).toBe(false)
    settings({ power: 'reply-groups' })
    await message(group, at(31))
    expect(await look(60)).toBe(true)
    expect(dispatched.map((b) => b.contactIds)).toEqual([[group.toHexString()]])
    settings({ power: 'view' })
    await message(group, at(61))
    expect(await look(90)).toBe(false)
  })

  test('"on demand" never wakes, and turning wakes on later does not replay what came before', async () => {
    const maria = await contact()

    settings({ wake: 'on-demand' })
    await look(0)
    await message(maria, at(1))
    expect(await look(30)).toBe(false)
    settings({ wake: 'each-message' })
    expect(await look(60)).toBe(false)
    expect(dispatched).toEqual([])
  })

  test('with no runtime to run it, a wake is only recorded and never replayed later', async () => {
    const maria = await contact()
    const logged: string[] = []

    await look(0)
    await message(maria, at(1))
    expect(await look(30, { dispatch: undefined, log: (event) => logged.push(event) })).toBe(false)
    expect(logged).toEqual(['whatsapp.wake_recorded'])
    expect(await look(60)).toBe(false)
    expect(dispatched).toEqual([])
  })

  test('the interval wakes at most once per period, only with something new', async () => {
    const maria = await contact()

    settings({ wake: 'interval', intervalMinutes: 15 })
    await look(0)
    expect(await look(30)).toBe(false)
    await message(maria, at(31))
    expect(await look(60)).toBe(true)
    await message(maria, at(61))
    expect(await look(120)).toBe(false)
    expect(await look(60 + 15 * 60)).toBe(true)
    expect(dispatched).toHaveLength(2)
  })

  test('two copies looking at once wake the bot once; a lost outcome is not repeated', async () => {
    const maria = await contact()

    await look(0)
    await message(maria, at(1))
    clock = at(30)
    let release: () => void = () => {}
    const held = new Promise<void>((done) => {
      release = done
    })
    const slow = wakeBot(
      deps({
        dispatch: async (batch) => {
          dispatched.push(batch)
          await held
          throw Object.assign(new Error('lost'), { code: 'timeout' })
        },
      }),
      number,
    )

    await Bun.sleep(50)
    expect(await wakeBot(deps(), number)).toBe(false)
    release()
    await expect(slow).rejects.toThrow('lost')
    expect(await look(60)).toBe(false)
    expect(dispatched).toHaveLength(1)
  })

  test('a number off, on another attempt or without an inbox is never woken', async () => {
    const maria = await contact()

    await look(0)
    await message(maria, at(1))
    const now = number

    number = { ...now, generation: 4 }
    expect(
      await wakeBot({ ...deps(), numbers: { ...deps().numbers, get: async () => number } }, now),
    ).toBe(false)
    number = now
    expect(await look(30, { liveInboxId: async () => null })).toBe(false)
    number = { ...now, state: 'reconnecting' }
    expect(await look(30)).toBe(false)
    expect(dispatched).toEqual([])
  })
})
