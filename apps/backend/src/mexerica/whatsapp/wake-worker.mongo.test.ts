import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'

import { inboxContacts, inboxMessages, wakeFields } from './inbox-docs'
import { readSettings, DEFAULT_SETTINGS } from './settings'
import {
  batchIds,
  claimWake,
  reserveWakes,
  settleWakes,
  WAKE_LEASE_MS,
  wakeHeld,
  wakeStates,
} from './wake-queue'
import { WAKE_BATCH_LIMIT, wakeBot } from './wake-worker'

import type { ContactDoc } from './inbox-docs'
import type { WhatsappNumber } from './numbers'
import type { WhatsappSettings } from './settings'
import type { WakeDeps } from './wake-worker'

const hasMongo = Boolean(process.env.TEST_MONGODB_URI)
const bot = `wake_${randomBytes(6).toString('hex')}`
const inboxId = new ObjectId()
const t0 = new Date('2026-12-05T12:00:00Z')
const at = (seconds: number) => new Date(t0.getTime() + seconds * 1000)

let number: WhatsappNumber
let clock = t0
const contacts = new Map<string, ContactDoc>()

const deps = (patch: Partial<WakeDeps> = {}): WakeDeps => ({
  numbers: {
    get: async () => number,
    async *all() {
      yield number
    },
  },
  liveInboxId: async () => inboxId,
  now: () => clock,
  ...patch,
})

async function contact(patch: { marked?: boolean; group?: boolean; listed?: boolean } = {}) {
  const doc: ContactDoc = {
    _id: new ObjectId(),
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
  }

  await inboxContacts().insertOne(doc)
  contacts.set(doc._id.toHexString(), doc)
  if (patch.listed ?? true) list(doc._id, true)

  return doc._id
}

function list(id: ObjectId, on: boolean) {
  const others = (number.replyTo ?? []).filter((other) => other !== id.toHexString())

  number = { ...number, replyTo: on ? [...others, id.toHexString()] : others }
}

async function mark(id: ObjectId, marked: boolean) {
  await inboxContacts().updateOne({ _id: id }, { $set: { marked } })
  contacts.set(id.toHexString(), { ...contacts.get(id.toHexString())!, marked })
  list(id, marked)
}

/** Stores a message as the intake does, with the number as it is at that moment. */
async function message(contactId: ObjectId, receivedAt: Date, fromMe = false) {
  const _id = new ObjectId()
  const { wake: mode, power } = readSettings(number.settings)
  const request =
    mode === 'on-demand' || power === 'view'
      ? undefined
      : { generation: number.generation, mode, replyTo: number.replyTo ?? [] }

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
    ...wakeFields(request, contacts.get(contactId.toHexString())!, fromMe),
  })

  return _id.toHexString()
}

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
    contacts.clear()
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

  test('each message of a contact the bot may answer is recorded once, by reference only', async () => {
    const maria = await contact()
    const first = await message(maria, at(10))
    const second = await message(maria, at(11))

    expect(await look(12)).toEqual({
      botId: bot,
      teamId: 'team',
      ownerId: 'owner',
      generation: 3,
      contactIds: [maria.toHexString()],
      messageIds: [first, second],
    })
    expect(await look(60)).toBeNull()
  })

  test('a message stored late, behind others already decided, is still recorded', async () => {
    const maria = await contact()

    await message(maria, at(20))
    expect(await look(21)).not.toBeNull()
    const late = await message(maria, at(5))

    expect((await look(22))?.messageIds).toEqual([late])
  })

  test('only contacts marked and listed both when it arrived and now; groups when allowed', async () => {
    const unmarked = await contact({ marked: false, listed: false })
    const unlisted = await contact({ listed: false })
    const group = await contact({ group: true })
    const own = await contact()

    await message(unmarked, at(1))
    await message(unlisted, at(1))
    await message(group, at(1))
    await message(own, at(1), true)
    // Marked after its message arrived: that message never wakes the bot.
    await mark(unmarked, true)
    expect(await look(30)).toBeNull()
    settings({ power: 'reply-groups' })
    await message(group, at(31))
    expect((await look(60))?.contactIds).toEqual([group.toHexString()])
    // Unmarked after it arrived: dropped when looked at.
    await message(group, at(61))
    await mark(group, false)
    expect(await look(90)).toBeNull()
  })

  test('what came while the bot woke only on demand, or on another attempt, never wakes it', async () => {
    const maria = await contact()

    settings({ wake: 'on-demand' })
    await message(maria, at(1))
    settings({ wake: 'each-message' })
    expect(await look(30)).toBeNull()
    await message(maria, at(31))
    settings({ wake: 'on-demand' })
    expect(await look(32)).toBeNull()
    settings({ wake: 'each-message' })
    expect(await look(33)).toBeNull()
    number = { ...number, generation: 2 }
    await message(maria, at(34))
    number = { ...number, generation: 3 }
    expect(await look(35)).toBeNull()
  })

  test('the interval records at most once per period, and only an eligible batch counts', async () => {
    const maria = await contact()
    const stranger = await contact()

    settings({ wake: 'interval', intervalMinutes: 15 })
    for (let i = 0; i < WAKE_BATCH_LIMIT; i++) await message(stranger, at(1))
    // They asked for a wake as they arrived; the contact was unmarked before the look.
    await mark(stranger, false)
    // A batch of nothing eligible does not start the period.
    expect(await look(30)).toBeNull()
    await message(maria, at(31))
    expect(await look(60)).not.toBeNull()
    await message(maria, at(61))
    expect(await look(120)).toBeNull()
    expect(await look(60 + 15 * 60)).not.toBeNull()
  })

  test('one copy at a time; a look that fails leaves its messages to the next', async () => {
    const maria = await contact()

    await message(maria, at(1))
    await wakeStates().insertOne({
      _id: bot,
      nextWakeAt: null,
      lease: { id: 'other', until: at(60) },
      updatedAt: t0,
    })
    expect(await look(30)).toBeNull()
    // The read of who may be answered fails after the messages were reserved.
    const failing = {
      length: 1,
      includes: () => {
        throw new Error('read failed')
      },
    }
    const broken = deps({
      numbers: { ...deps().numbers, get: async () => ({ ...number, replyTo: failing as never }) },
    })

    clock = at(61)
    await expect(wakeBot(broken, number)).rejects.toThrow('read failed')
    expect((await look(62))?.contactIds).toEqual([maria.toHexString()])
  })

  test('a look whose reservation ran out and went to another settles nothing of it', async () => {
    const maria = await contact()
    const id = new ObjectId(await message(maria, at(1)))
    const slow = await reserveWakes(inboxId, 'slow', WAKE_BATCH_LIMIT, at(2))
    const later = at(3 + WAKE_LEASE_MS / 1000)

    expect(slow.map((m) => m._id)).toEqual([id])
    expect(
      (await reserveWakes(inboxId, 'next', WAKE_BATCH_LIMIT, later)).map((m) => m._id),
    ).toEqual([id])
    expect(await settleWakes([id], [], 'slow', () => at(4))).toEqual([])
    expect(await settleWakes([id], [], 'next', () => later)).toEqual([id])
    // The decision stays on the messages: the batch can be read back even if this answer is lost.
    expect(await batchIds('next')).toEqual([id])
    expect(await reserveWakes(inboxId, 'third', WAKE_BATCH_LIMIT, later)).toEqual([])
  })

  test('a look so slow that its reservation ran out settles nothing, even with nobody else', async () => {
    const maria = await contact()

    await message(maria, at(1))
    let reads = 0
    const slow = deps({
      numbers: {
        ...deps().numbers,
        get: async () => number,
      },
      now: () => (reads++ < 1 ? at(30) : new Date(at(31).getTime() + WAKE_LEASE_MS)),
    })

    expect(await wakeBot(slow, number)).toBeNull()
    await wakeStates().updateOne({ _id: bot }, { $set: { lease: null } })
    expect((await look(32 + WAKE_LEASE_MS / 1000))?.contactIds).toEqual([maria.toHexString()])
  })

  test('an interval look that lost its lease before starting the period gives everything back', async () => {
    const maria = await contact()

    settings({ wake: 'interval', intervalMinutes: 15 })
    await message(maria, at(1))
    const stolen = deps({
      numbers: {
        ...deps().numbers,
        get: async () => {
          await wakeStates().updateOne({ _id: bot }, { $set: { 'lease.id': 'other' } })

          return number
        },
      },
    })

    clock = at(30)
    expect(await wakeBot(stolen, number)).toBeNull()
    expect((await wakeStates().findOne({ _id: bot }))?.nextWakeAt).toBeNull()
    await wakeStates().updateOne({ _id: bot }, { $set: { lease: null } })
    expect((await look(31))?.contactIds).toEqual([maria.toHexString()])
  })

  test('a look that died leaves its lease and its messages to a later one', async () => {
    const maria = await contact()

    await message(maria, at(1))
    await inboxMessages().updateMany(
      { botId: bot },
      { $set: { 'wake.takenBy': 'dead', 'wake.takenUntil': at(60) } },
    )
    await wakeStates().insertOne({
      _id: bot,
      nextWakeAt: null,
      lease: { id: 'dead', until: at(60) },
      updatedAt: t0,
    })
    expect(await look(30)).toBeNull()
    expect((await look(61 + WAKE_LEASE_MS / 1000))?.contactIds).toEqual([maria.toHexString()])
  })

  test('a number off, on another attempt or without an inbox is never looked at', async () => {
    const maria = await contact()

    await message(maria, at(1))
    const now = number

    number = { ...now, generation: 4 }
    expect(await wakeBot(deps(), now)).toBeNull()
    number = now
    expect(await look(30, { liveInboxId: async () => null })).toBeNull()
    number = { ...now, state: 'reconnecting' }
    expect(await look(30)).toBeNull()
    number = now
    expect(await look(31)).not.toBeNull()
  })

  test('a number retired during the look leaves no wake record behind', async () => {
    const maria = await contact()

    await message(maria, at(1))
    expect(await look(30, { numbers: { ...deps().numbers, get: async () => null } })).toBeNull()
    expect(await wakeStates().findOne({ _id: bot })).toBeNull()
    expect(await look(31)).not.toBeNull()
    expect(await wakeStates().findOne({ _id: bot })).not.toBeNull()
  })

  test('a look on a retired number never deletes a record another look holds', async () => {
    const maria = await contact()

    await message(maria, at(1))
    const taken = {
      ...deps().numbers,
      get: async () => {
        await wakeStates().updateOne({ _id: bot }, { $set: { 'lease.id': 'other' } })

        return null
      },
    }

    expect(await look(30, { numbers: taken })).toBeNull()
    expect((await wakeStates().findOne({ _id: bot }))?.lease?.id).toBe('other')
  })

  test('a transcript on its way holds the wake, a minute at most from the oldest message', async () => {
    const maria = await contact()
    const joao = await contact()
    let asked = 0
    const holdFor: WakeDeps['holdFor'] = () => {
      asked++

      return Promise.resolve(true)
    }

    await message(maria, at(1))
    expect(await look(2, { holdFor })).toBeNull()
    expect(await look(30, { holdFor })).toBeNull()
    expect(asked).toBe(2)
    // Another audio arriving does not push the wait further: the oldest message sets it.
    await message(joao, at(55))
    expect(new Set((await look(62, { holdFor }))?.contactIds)).toEqual(
      new Set([maria.toHexString(), joao.toHexString()]),
    )
    expect(asked).toBe(2)
  })

  test('a turn gets the wake and its lease, and the lease is freed only when the turn ends', async () => {
    const maria = await contact()
    let finish = () => {}
    const turns: { batch: unknown; leaseId: string; held: boolean }[] = []
    const runTurn: WakeDeps['runTurn'] = async (batch, leaseId) => {
      turns.push({ batch, leaseId, held: await wakeHeld(bot, leaseId, clock) })
      await new Promise<void>((done) => {
        finish = done
      })
    }

    await message(maria, at(1))
    const recorded = await look(2, { runTurn })

    await Bun.sleep(20)
    expect(turns).toEqual([{ batch: recorded, leaseId: expect.any(String), held: true }])
    expect(await claimWake(bot, at(3))).toBeNull()
    await message(maria, at(4))
    expect(await look(5, { runTurn })).toBeNull()
    finish()
    await Bun.sleep(20)
    expect(await wakeHeld(bot, turns[0]?.leaseId ?? '', at(6))).toBe(false)
    expect((await look(7))?.contactIds).toEqual([maria.toHexString()])
  })
})
