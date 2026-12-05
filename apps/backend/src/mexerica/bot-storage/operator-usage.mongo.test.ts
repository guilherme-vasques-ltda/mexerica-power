import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { warnPastAlert } from './operator-usage'
import { storageAlerts, storageUsage } from './store'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const USER = `alert-${crypto.randomUUID()}`
const HOUR = 60 * 60 * 1000

describe.skipIf(!mongoEnabled)('the operator usage warning', () => {
  beforeAll(async () => {
    await connectDb()
    await storageAlerts().deleteMany({})
    await storageUsage().insertOne({ _id: USER, bytes: 10, updatedAt: new Date() })
  })

  afterAll(async () => {
    await storageUsage().deleteOne({ _id: USER })
    await storageAlerts().deleteMany({})
    await closeDb()
  })

  test('of many server processes checking at once, one warns, and only once an hour', async () => {
    const at = Date.now()
    const first = await Promise.all(Array.from({ length: 6 }, () => warnPastAlert(1, at)))

    expect(first.filter(Boolean)).toHaveLength(1)
    expect(await warnPastAlert(1, at + HOUR - 1)).toBe(false)
    const next = await Promise.all(Array.from({ length: 6 }, () => warnPastAlert(1, at + HOUR)))

    expect(next.filter(Boolean)).toHaveLength(1)
  })

  test('below the line, or with no line set, nobody warns', async () => {
    expect(await warnPastAlert(Number.MAX_SAFE_INTEGER, Date.now() + 10 * HOUR)).toBe(false)
    expect(await warnPastAlert(null, Date.now() + 10 * HOUR)).toBe(false)
  })
})
