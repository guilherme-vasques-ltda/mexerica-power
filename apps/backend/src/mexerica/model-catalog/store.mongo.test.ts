import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb, db } from '@/lib/db'

import { DAILY_REFRESH_MS } from '../daily-refresh'

import { planReading } from './catalog'
import { refreshModelCatalog } from './refresh'
import { mongoModelCatalogStore } from './store'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const now = new Date('2026-12-18T12:00:00Z')
const readings = [
  {
    source: 'models.dev',
    models: [
      {
        id: 'google/gemini-4',
        provider: 'google',
        name: 'Gemini 4',
        price: { input: 1, output: 2, tiered: true as const },
      },
    ],
  },
]
const clear = () => db().collection('mexerica_model_catalog').deleteMany({})

describe.skipIf(!mongoEnabled)('the stored model catalog with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    await clear()
  })

  afterAll(async () => {
    await clear()
    await closeDb()
  })

  test('keeps a reading, refuses a stale one, and gives one lease at a time', async () => {
    const store = mongoModelCatalogStore()
    const later = new Date(now.getTime() + 60_000)
    const first = planReading(null, readings, now)

    expect(await store.read()).toBeNull()
    expect(await store.save(first)).toBe(true)
    expect(await store.save(first)).toBe(false)
    expect(await store.read()).toMatchObject({ version: 1, readAt: now, lists: first.lists })
    expect((await store.read())?.models[0]).toMatchObject({
      ...readings[0]?.models[0],
      prices: { direct: { input: 1, output: 2, tiered: true } },
      missing: 0,
    })

    const second = planReading(await store.read(), readings, later)

    expect(await store.save(second)).toBe(true)
    expect(await store.save(second)).toBe(false)

    expect(await store.claim(now, later)).toBe(true)
    expect(await store.claim(now, later)).toBe(false)
    expect(await store.claim(later, new Date(later.getTime() + 1))).toBe(true)
    await store.release()
  })

  test('two instances at once keep a single reading', async () => {
    await clear()
    let reads = 0
    const refresh = () =>
      refreshModelCatalog({
        now: () => now,
        read: () => {
          reads++

          return Promise.resolve(readings)
        },
      })
    const results = await Promise.all([refresh(), refresh()])

    expect(results.filter(Boolean)).toHaveLength(1)
    expect(reads).toBe(1)
    expect((await mongoModelCatalogStore().read())?.version).toBe(1)
    const nextDay = new Date(now.getTime() + DAILY_REFRESH_MS)

    expect(
      await refreshModelCatalog({ now: () => nextDay, read: () => Promise.resolve(readings) }),
    ).toBe(true)
    expect((await mongoModelCatalogStore().read())?.version).toBe(2)
  })
})
