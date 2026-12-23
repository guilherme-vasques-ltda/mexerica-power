import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { Collection } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'
import { MEXERICA_TEAM_DATA } from '@/mexerica/team-data/registry'

import { transcriptionJobs } from './jobs'
import {
  transcriptionAlerts,
  transcriptionLedger,
  transcriptionQuotas,
  transcriptionUsage,
  usageId,
} from './store'
import {
  monthUsage,
  releaseStaleHolds,
  reserveInTurn,
  reserveMinutes,
  settleMinutes,
  warnPastAlert,
} from './usage'

import type { TranscriptionJob } from './jobs'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const run = randomBytes(6).toString('hex')
const owner = `owner_${run}`
const now = new Date('2026-12-05T12:00:00Z')
const settings = { freeMinutes: 10, alertMinutes: null }
let count = 0

const job = (seconds: number, userId = owner) => ({
  _id: `${run}${count++}`,
  ownerId: userId,
  seconds,
  createdAt: now,
})
const usage = (userId = owner) => transcriptionUsage().findOne({ _id: usageId(userId, now) })
const records = (name: string) => db().collection<{ _id: string } & Record<string, unknown>>(name)
/** An account id that is a valid ObjectId and still carries this run, for the cleanup. */
const account = () => `${run}${randomBytes(6).toString('hex')}`
const minuteEntries = MEXERICA_TEAM_DATA.filter((entry) =>
  entry.collection.startsWith('mexerica_transcription_'),
)

/** The account's deletion is asked for, then the registry erases it and writes the receipt. */
async function eraseAccount(userId: string) {
  await records('account_deletion_requests').insertOne({ _id: userId, status: 'completed' })
  for (const entry of minuteEntries) await entry.eraseAccount?.(userId)
  await records('mexerica_data_erasures').insertOne({ _id: `account:${userId}`, erasedAt: now })
}

/** The erasure runs right before the next write, the ledger's, after its note was read. */
const eraseBeforeLedger = (userId: string) =>
  spyOn(Collection.prototype, 'insertOne').mockImplementationOnce(async function (
    this: Collection,
    ...args: Parameters<Collection['insertOne']>
  ) {
    expect(this.collectionName).toBe('mexerica_transcription_ledger')
    await eraseAccount(userId)

    return this.insertOne(...args)
  } as never)

async function expectNothingLeft(userId: string) {
  expect(await transcriptionLedger().countDocuments({ userId })).toBe(0)
  expect(await transcriptionUsage().countDocuments({ userId })).toBe(0)
}

describe.skipIf(!mongoEnabled)('managed transcription minutes with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await transcriptionUsage().deleteMany({ userId: { $regex: run } })
    await transcriptionLedger().deleteMany({ userId: { $regex: run } })
    await transcriptionQuotas().deleteMany({ _id: { $regex: run } })
    await transcriptionJobs().deleteMany({ _id: { $regex: `^${run}` } })
    await records('account_deletion_requests').deleteMany({ _id: { $regex: `^${run}` } })
    await records('mexerica_data_erasures').deleteMany({ _id: { $regex: `^account:${run}` } })
    await closeDb()
  })

  test('files hold whole minutes at once and never share the room left', async () => {
    const files = Array.from({ length: 8 }, () => job(90))
    const held = await Promise.all(files.map((file) => reserveMinutes(file, settings, now)))

    // Ten free minutes hold five files of two minutes, whatever order they come in.
    expect(held.filter(Boolean)).toHaveLength(5)
    expect(await usage()).toMatchObject({ minutes: 0, reserved: 10 })
    const kept = files.filter((_, index) => held[index])

    // Asking again for a file that holds its minutes changes nothing.
    expect(await reserveMinutes(kept[0]!, settings, now)).toBe(true)
    expect((await usage())?.reserved).toBe(10)
    for (const file of kept) await settleMinutes(file, null, settings, now)
    expect(await usage()).toMatchObject({ minutes: 0, reserved: 0, holds: {} })
  })

  test('a file ends once: billed minutes count, and those past the free ones go to the ledger', async () => {
    const person = `p1_${run}`
    const first = job(300, person)
    const second = job(300, person)
    const third = job(240, person)

    await transcriptionQuotas().insertOne({
      _id: person,
      limitMinutes: 20,
      source: 'admin',
      updatedAt: now,
    })
    expect(await reserveMinutes(first, settings, now)).toBe(true)
    expect(await reserveMinutes(second, settings, now)).toBe(true)
    expect(await reserveMinutes(job(700, person), settings, now)).toBe(false)
    // Billed past what it held: the person pays what was held, the rest is the operator's.
    await settleMinutes(first, 361, settings, now)
    await settleMinutes(first, 361, settings, now)
    expect(await usage(person)).toMatchObject({ minutes: 5, reserved: 5, absorbed: 2 })
    await settleMinutes(second, 300, settings, now)
    expect(await reserveMinutes(third, settings, now)).toBe(true)
    await settleMinutes(third, 200, settings, now)
    expect(await usage(person)).toMatchObject({ minutes: 14, reserved: 0, billed: {} })
    const ledger = await transcriptionLedger().find({ userId: person }).toArray()

    expect(ledger.map((entry) => entry.minutes)).toEqual([4])
    expect(await monthUsage(person, settings, now)).toEqual({
      month: '2026-12',
      usedMinutes: 16,
      reservedMinutes: 0,
      limitMinutes: 20,
    })
  })

  test('a file longer than it declared takes the room of its real length', async () => {
    const person = `p4_${run}`
    const short = job(1, person)

    expect(await reserveMinutes(short, settings, now)).toBe(true)
    await settleMinutes(short, 9 * 60, settings, now)
    expect(await usage(person)).toMatchObject({ minutes: 1, absorbed: 8, reserved: 0 })
    expect(await transcriptionLedger().countDocuments({ userId: person })).toBe(0)
    expect(await monthUsage(person, settings, now)).toMatchObject({ usedMinutes: 9 })
    expect(await reserveMinutes(job(61, person), settings, now)).toBe(false)
    expect(await reserveMinutes(job(60, person), settings, now)).toBe(true)
  })

  test('received files hold minutes one at a time, so the first one’s real length counts', async () => {
    const person = `turn_${run}`
    const files = Array.from({ length: 10 }, () => job(1, person))
    const held = await Promise.all(files.map((file) => reserveInTurn(file, settings, now)))
    const first = files[held.indexOf(true)]!
    const next = files.find((file) => file !== first)!

    expect(held.filter((answer) => answer === true)).toHaveLength(1)
    expect(held.filter((answer) => answer === 'wait')).toHaveLength(9)
    // A retry of the one that holds goes on; the others still wait.
    expect(await reserveInTurn(first, settings, now)).toBe(true)
    expect(await reserveInTurn(next, settings, now)).toBe('wait')
    // Declared as one second, it took the whole month.
    await settleMinutes(first, 600, settings, now)
    expect(await reserveInTurn(next, settings, now)).toBe(false)
    expect(await usage(person)).toMatchObject({ minutes: 1, absorbed: 9, reserved: 0 })
  })

  test('minutes settled by a server that stopped before the ledger reach it once', async () => {
    const person = `p3_${run}`
    const file = job(120, person)
    const later = job(60, person)

    await transcriptionQuotas().insertOne({
      _id: person,
      limitMinutes: 10,
      source: 'admin',
      updatedAt: now,
    })
    expect(await reserveMinutes(file, { ...settings, freeMinutes: 0 }, now)).toBe(true)
    // As if the ledger write failed: the hold is gone and only the note is left.
    // Only the ledger inserts while the minutes are settled.
    const down = spyOn(Collection.prototype, 'insertOne').mockImplementation(() =>
      Promise.reject(new Error('down')),
    )

    await expect(settleMinutes(file, 120, { ...settings, freeMinutes: 0 }, now)).rejects.toThrow()
    down.mockRestore()
    expect(await usage(person)).toMatchObject({ minutes: 2, reserved: 0 })
    expect(await transcriptionLedger().countDocuments({ userId: person })).toBe(0)

    await settleMinutes(file, 120, { ...settings, freeMinutes: 0 }, now)
    await settleMinutes(file, 120, { ...settings, freeMinutes: 0 }, now)
    expect(await usage(person)).toMatchObject({ minutes: 2, billed: {} })
    expect(await transcriptionLedger().countDocuments({ userId: person })).toBe(1)

    // A note no retry comes back for is written by the sweep.
    await transcriptionUsage().updateOne(
      { _id: usageId(person, now) },
      { $set: { [`billed.${later._id}`]: { entry: `${later._id}:1`, past: 1, at: now } } },
    )
    await releaseStaleHolds(now)
    await releaseStaleHolds(now)
    expect(
      (await transcriptionLedger().find({ userId: person }).toArray()).map((e) => e.minutes),
    ).toEqual([2, 1])
  })

  test('a hold whose record is gone is given back, but not one still running', async () => {
    const person = `p2_${run}`
    const gone = job(60, person)
    const running = job(60, person)

    await reserveMinutes(gone, settings, now)
    await reserveMinutes(running, settings, now)
    await transcriptionJobs().insertOne({ _id: running._id } as unknown as TranscriptionJob)
    expect(await releaseStaleHolds(new Date(now.getTime() + 60_000))).toBe(0)
    expect(await releaseStaleHolds(new Date(now.getTime() + 11 * 60_000))).toBeGreaterThanOrEqual(1)
    const left = await usage(person)

    expect(left?.reserved).toBe(1)
    expect(Object.keys(left?.holds ?? {})).toEqual([running._id])
  })

  test('an account erased after its note was read keeps no ledger entry and no month', async () => {
    const settled = account()
    const swept = account()
    const free = { ...settings, freeMinutes: 0 }
    const file = job(120, settled)
    const later = job(60, swept)

    await transcriptionQuotas().insertOne({
      _id: settled,
      limitMinutes: 10,
      source: 'admin',
      updatedAt: now,
    })
    expect(await reserveMinutes(file, free, now)).toBe(true)
    let erasing = eraseBeforeLedger(settled)

    await settleMinutes(file, 120, free, now)
    erasing.mockRestore()
    await expectNothingLeft(settled)

    // A note the sweep reads before the erasure is not written after it either.
    await transcriptionUsage().insertOne({
      _id: usageId(swept, now),
      userId: swept,
      month: '2026-12',
      minutes: 1,
      reserved: 0,
      billed: { [later._id]: { entry: `${later._id}:1`, past: 1, at: now } },
      updatedAt: now,
    })
    erasing = eraseBeforeLedger(swept)
    await releaseStaleHolds(now)
    erasing.mockRestore()
    await expectNothingLeft(swept)

    // Neither a retry nor the sweeps bring anything back.
    await settleMinutes(file, 120, free, now)
    await releaseStaleHolds(new Date(now.getTime() + 11 * 60_000))
    // A server that stopped between its write and the check leaves rows the registry sweeps.
    await transcriptionLedger().insertOne({
      _id: `${file._id}:late`,
      userId: settled,
      month: '2026-12',
      minutes: 2,
      at: now,
    })
    await transcriptionUsage().insertOne({
      _id: usageId(settled, now),
      userId: settled,
      month: '2026-12',
      minutes: 2,
      reserved: 0,
      updatedAt: now,
    })
    for (const sweep of new Set(minuteEntries.flatMap((entry) => entry.sweep ?? [])))
      await sweep(now)
    for (const person of [settled, swept]) await expectNothingLeft(person)
  })

  test('an account whose deletion was asked for holds nothing and opens no month', async () => {
    const person = account()

    await records('account_deletion_requests').insertOne({ _id: person, status: 'requested' })
    expect(await reserveMinutes(job(60, person), settings, now)).toBe(false)
    expect(await usage(person)).toBeNull()
  })

  test('the operator is warned once an hour past the month’s alert', async () => {
    await transcriptionAlerts().deleteOne({ _id: 'usage' })
    expect(await warnPastAlert(1, '2026-12', now)).toBe(true)
    expect(await warnPastAlert(1, '2026-12', new Date(now.getTime() + 60_000))).toBe(false)
    expect(await warnPastAlert(10_000_000, '2026-12', now)).toBe(false)
    expect(await warnPastAlert(null, '2026-12', now)).toBe(false)
    await transcriptionAlerts().deleteOne({ _id: 'usage' })
  })
})
