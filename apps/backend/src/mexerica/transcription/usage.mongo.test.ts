import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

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

describe.skipIf(!mongoEnabled)('managed transcription minutes with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await transcriptionUsage().deleteMany({ userId: { $regex: run } })
    await transcriptionLedger().deleteMany({ userId: { $regex: run } })
    await transcriptionQuotas().deleteMany({ _id: { $regex: run } })
    await transcriptionJobs().deleteMany({ _id: { $regex: `^${run}` } })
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

    await transcriptionQuotas().insertOne({
      _id: person,
      limitMinutes: 20,
      source: 'admin',
      updatedAt: now,
    })
    expect(await reserveMinutes(first, settings, now)).toBe(true)
    expect(await reserveMinutes(second, settings, now)).toBe(true)
    expect(await reserveMinutes(job(700, person), settings, now)).toBe(false)
    await settleMinutes(first, 361, settings, now)
    await settleMinutes(first, 361, settings, now)
    expect(await usage(person)).toMatchObject({ minutes: 7, reserved: 5 })
    await settleMinutes(second, 300, settings, now)
    expect(await usage(person)).toMatchObject({ minutes: 12, reserved: 0 })
    const ledger = await transcriptionLedger().find({ userId: person }).toArray()

    expect(ledger.map((entry) => entry.minutes)).toEqual([2])
    expect(await monthUsage(person, settings, now)).toEqual({
      month: '2026-12',
      usedMinutes: 12,
      reservedMinutes: 0,
      limitMinutes: 20,
    })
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

  test('the operator is warned once an hour past the month’s alert', async () => {
    await transcriptionAlerts().deleteOne({ _id: 'usage' })
    expect(await warnPastAlert(1, '2026-12', now)).toBe(true)
    expect(await warnPastAlert(1, '2026-12', new Date(now.getTime() + 60_000))).toBe(false)
    expect(await warnPastAlert(10_000_000, '2026-12', now)).toBe(false)
    expect(await warnPastAlert(null, '2026-12', now)).toBe(false)
    await transcriptionAlerts().deleteOne({ _id: 'usage' })
  })
})
