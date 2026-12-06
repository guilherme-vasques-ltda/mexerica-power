import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb, db } from '@/lib/db'

import { createTranscriptionLedgerRoutes } from './ledger-routes'
import { transcriptionLedger, transcriptionQuotas, transcriptionUsage, usageId } from './store'
import { translate } from './translate'
import {
  monthChars,
  releaseStaleCharHolds,
  reserveChars,
  settleChars,
  STALE_CHAR_HOLD_MS,
} from './translation-usage'
import { releaseStaleHolds } from './usage'

import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const run = randomBytes(6).toString('hex')
const now = new Date('2026-12-05T12:00:00Z')
const settings = { freeChars: 100 }
let count = 0
const person = () => `${run}${String(count++)}`
const usage = (userId: string) => transcriptionUsage().findOne({ _id: usageId(userId, now) })
const deletionRequests = () => db().collection<{ _id: string }>('account_deletion_requests')
const TOKEN = 'l'.repeat(40)
const full = {
  enabled: true,
  managedKey: 'operator-key',
  apiUrl: 'https://api.example.test',
  ledgerToken: TOKEN,
  translation: { freeChars: 100, overageUsdPerMChars: null, maxChars: 1000 },
} as unknown as MexericaTranscriptionSettings

describe.skipIf(!mongoEnabled)('managed translation characters with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await transcriptionUsage().deleteMany({ userId: { $regex: `^${run}` } })
    await transcriptionLedger().deleteMany({ userId: { $regex: `^${run}` } })
    await transcriptionQuotas().deleteMany({ _id: { $regex: `^${run}` } })
    await deletionRequests().deleteMany({ _id: { $regex: `^${run}` } })
    await closeDb()
  })

  test('translations racing for the month never share the room left', async () => {
    const userId = person()
    const held = await Promise.all(
      Array.from({ length: 8 }, () => reserveChars(userId, 30, settings, now)),
    )

    // A hundred free characters hold three translations of thirty, whatever order they come in.
    expect(held.filter((result) => result.held)).toHaveLength(3)
    expect(held.find((result) => !result.held)).toEqual({ held: null, reason: 'full' })
    expect(await usage(userId)).toMatchObject({ charsReserved: 90, minutes: 0, reserved: 0 })
  })

  test('a quota record raises the limit; the minutes stay as they were', async () => {
    const userId = person()

    await transcriptionQuotas().insertOne({
      _id: userId,
      limitChars: 500,
      source: 'commercial',
      updatedAt: now,
    })
    expect((await reserveChars(userId, 400, settings, now)).held).not.toBeNull()
    expect(await monthChars(userId, settings, now)).toEqual({
      month: '2026-12',
      usedChars: 0,
      reservedChars: 400,
      limitChars: 500,
    })
  })

  test('settling charges what was billed, never past the hold, and ledgers past the free', async () => {
    const userId = person()
    const first = (await reserveChars(userId, 80, settings, now)).held!

    await settleChars(first, 60, settings, now)
    expect(await usage(userId)).toMatchObject({ chars: 60, charsReserved: 0, charHolds: {} })
    // Settling again changes nothing.
    await settleChars(first, 60, settings, now)
    expect((await usage(userId))?.chars).toBe(60)

    await transcriptionQuotas().insertOne({
      _id: userId,
      limitChars: 1000,
      source: 'commercial',
      updatedAt: now,
    })
    const second = (await reserveChars(userId, 100, settings, now)).held!

    await settleChars(second, 150, settings, now)
    expect(await usage(userId)).toMatchObject({ chars: 160, charsAbsorbed: 50, charsBilled: {} })
    const entries = await transcriptionLedger().find({ userId }).toArray()

    expect(entries).toMatchObject([{ unit: 'chars', chars: 60, minutes: 0, month: '2026-12' }])
  })

  test('a failed translation gives its hold back', async () => {
    const userId = person()
    const hold = (await reserveChars(userId, 100, settings, now)).held!

    await settleChars(hold, null, settings, now)
    expect(await usage(userId)).toMatchObject({ chars: 0, charsReserved: 0, charHolds: {} })
    expect(await transcriptionLedger().countDocuments({ userId })).toBe(0)
  })

  test('stale holds are given back by the minutes sweep and before the next hold', async () => {
    const userId = person()
    const old = new Date(now.getTime() - STALE_CHAR_HOLD_MS - 1)

    await reserveChars(userId, 40, settings, old)
    expect(await releaseStaleCharHolds(new Date(old.getTime() + 1))).toBe(0)
    expect(await releaseStaleHolds(now)).toBeGreaterThanOrEqual(1)
    expect(await usage(userId)).toMatchObject({ charsReserved: 0, charHolds: {} })

    // A hold left by a stopped server does not keep the room from the next translation.
    await reserveChars(userId, 30, settings, old)
    expect((await reserveChars(userId, 80, settings, now)).held).not.toBeNull()
    expect((await usage(userId))?.charsReserved).toBe(80)
  })

  test('an account being deleted holds nothing and keeps no month', async () => {
    const userId = person()

    await deletionRequests().insertOne({ _id: userId })
    expect(await reserveChars(userId, 1, settings, now)).toEqual({ held: null, reason: 'deleted' })
    expect(await transcriptionUsage().countDocuments({ userId })).toBe(0)
    const result = await translate(
      { userId, text: 'a', source: 'pt', targets: ['en'] },
      {
        settings: () => full,
        ownerKey: () => Promise.resolve(null),
        deletionPending: () => Promise.resolve(true),
      },
    )

    expect(result).toEqual({ ok: false, code: 'account_deletion_pending' })
  })

  test('the ledger serves characters only to a reader that asks for them', async () => {
    const userId = person()

    await transcriptionLedger().insertMany([
      { _id: `${userId}:m`, userId, month: '2026-12', minutes: 5, at: now },
      {
        _id: `chars:${userId}`,
        userId,
        month: '2026-12',
        minutes: 0,
        unit: 'chars',
        chars: 9,
        at: now,
      },
    ])
    const ledger = createTranscriptionLedgerRoutes(() => full)
    const read = async (query: string) => {
      const response = await ledger.request(`/entries${query}`, {
        headers: { Authorization: `Bearer ${TOKEN}` },
      })
      const { entries } = (await response.json()) as {
        entries: ({ userId: string } & Record<string, unknown>)[]
      }

      return entries.filter((entry) => entry.userId === userId)
    }

    expect(await read('')).toEqual([
      { id: `${userId}:m`, userId, month: '2026-12', minutes: 5, at: now.toISOString() },
    ])
    expect(await read('?unit=chars')).toEqual([
      {
        id: `chars:${userId}`,
        userId,
        month: '2026-12',
        unit: 'chars',
        chars: 9,
        at: now.toISOString(),
      },
    ])
  })
})
