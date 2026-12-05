import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'

import { inboxContacts, inboxMessages } from './inbox-docs'
import { DEFAULT_SETTINGS } from './settings'
import { WAKE_LEASE_MS, wakeStates } from './wake-queue'
import { wakeBot } from './wake-worker'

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

/** Stores a message as the intake does: asking for a wake unless the bot wakes only on demand. */
async function message(
  contactId: ObjectId,
  receivedAt: Date,
  options: { fromMe?: boolean; generation?: number } = {},
) {
  const _id = new ObjectId()
  const { wake } = number.settings as WhatsappSettings
  const fromMe = options.fromMe ?? false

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
    ...(wake === 'on-demand' || fromMe
      ? {}
      : { wake: { generation: options.generation ?? number.generation, mode: wake } }),
  })

  return _id.toHexString()
}

/** Moves the clock, then looks once. */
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
    const first = await message(maria, at(10))
    const second = await message(maria, at(11))

    expect(await look(12)).toBe(true)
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

  test('a message stored late, behind others already taken, still wakes the bot', async () => {
    const maria = await contact()

    await message(maria, at(20))
    expect(await look(21)).toBe(true)
    const late = await message(maria, at(5))

    expect(await look(22)).toBe(true)
    expect(dispatched.map((b) => b.messageIds)).toEqual([[expect.any(String)], [late]])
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
    await message(listed, at(1), { fromMe: true })
    expect(await look(30)).toBe(false)
    settings({ power: 'reply-groups' })
    await message(group, at(31))
    expect(await look(60)).toBe(true)
    expect(dispatched.map((b) => b.contactIds)).toEqual([[group.toHexString()]])
    settings({ power: 'view' })
    await message(group, at(61))
    expect(await look(90)).toBe(false)
  })

  test('a message that came while the bot woke only on demand never wakes it later', async () => {
    const maria = await contact()

    settings({ wake: 'on-demand' })
    await message(maria, at(1))
    expect(await look(30)).toBe(false)
    settings({ wake: 'each-message' })
    expect(await look(60)).toBe(false)
    // One that asked for a wake, read once the owner switched to "on demand", is dropped.
    await message(maria, at(61))
    settings({ wake: 'on-demand' })
    expect(await look(62)).toBe(false)
    settings({ wake: 'each-message' })
    expect(await look(63)).toBe(false)
    expect(dispatched).toEqual([])
  })

  test('a message of an earlier attempt of the number never wakes the bot', async () => {
    const maria = await contact()

    await message(maria, at(1), { generation: 2 })
    expect(await look(30)).toBe(false)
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

  test('one copy at a time: the lease is kept while the bot runs, and lost means stop', async () => {
    const maria = await contact()

    await message(maria, at(1))
    clock = at(30)
    let release: () => void = () => {}
    let aborted = false
    const held = new Promise<void>((done) => {
      release = done
    })
    const slow = wakeBot(
      deps({
        renewEveryMs: 20,
        dispatch: async (batch, signal) => {
          dispatched.push(batch)
          signal.addEventListener('abort', () => {
            aborted = true
          })
          await held
          throw Object.assign(new Error('lost'), { code: 'timeout' })
        },
      }),
      number,
    )

    await Bun.sleep(30)
    await message(maria, at(31))
    expect(await wakeBot(deps(), number)).toBe(false)
    // Past the first lease the running copy has renewed it: no second turn starts.
    clock = new Date(at(30).getTime() + WAKE_LEASE_MS + 1000)
    await Bun.sleep(60)
    expect(await wakeBot(deps(), number)).toBe(false)
    // Another copy took the lease: the running turn is told to stop.
    await wakeStates().updateOne({ _id: bot }, { $set: { 'lease.id': 'other' } })
    await Bun.sleep(60)
    expect(aborted).toBe(true)
    release()
    await expect(slow).rejects.toThrow('lost')
    await wakeStates().updateOne({ _id: bot }, { $set: { lease: null } })
    // The lost outcome is not repeated; the newer message wakes the bot once.
    expect(await look(60 + WAKE_LEASE_MS / 1000)).toBe(true)
    expect(dispatched.map((b) => b.messageIds.length)).toEqual([1, 1])
  })

  test('a lease left by a copy that died is taken over once it ends', async () => {
    const maria = await contact()

    await wakeStates().insertOne({
      _id: bot,
      nextWakeAt: null,
      lease: { id: 'dead', until: at(60) },
      updatedAt: t0,
    })
    await message(maria, at(1))
    expect(await look(30)).toBe(false)
    expect(await look(61)).toBe(true)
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
