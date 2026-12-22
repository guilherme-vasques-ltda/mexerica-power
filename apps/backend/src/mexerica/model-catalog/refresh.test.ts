import { expect, mock, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { DAILY_REFRESH_MS } from '../daily-refresh'

import { refreshModelCatalog } from './refresh'
import { createModelCatalogRoutes, modelCatalogCapabilities } from './routes'
import { memoryModelCatalogStore } from './store-testing'

const start = new Date('2026-12-01T12:00:00Z')
const model = { id: 'google/gemini-4', provider: 'google', name: 'Gemini 4' }
const reading = () => Promise.resolve([{ source: 'models.dev', models: [model] }])

test('a reading is kept once a day, whoever asks', async () => {
  const store = memoryModelCatalogStore()
  const read = mock(reading)
  let now = start
  const refresh = () => refreshModelCatalog({ store, read, now: () => now })

  expect(await refresh()).toBe(true)
  // Another instance whose check passed before this reading was kept takes the lease next.
  expect(await refresh()).toBe(false)
  expect(read).toHaveBeenCalledTimes(1)
  now = new Date(start.getTime() + DAILY_REFRESH_MS)
  expect(await refresh()).toBe(true)
  expect(store.state).toMatchObject({ version: 2, readAt: now })
})

test('while another instance holds the lease nothing is read', async () => {
  const store = memoryModelCatalogStore()
  const read = mock(reading)

  await store.claim(start, new Date(start.getTime() + 60_000))
  expect(await refreshModelCatalog({ store, read, now: () => start })).toBe(false)
  expect(read).not.toHaveBeenCalled()
})

test('a failed reading keeps the last good catalog and counts nothing missing', async () => {
  const store = memoryModelCatalogStore()

  await refreshModelCatalog({ store, read: reading, now: () => start })
  const kept = store.state
  const later = new Date(start.getTime() + 5 * DAILY_REFRESH_MS)

  for (let attempt = 0; attempt < 5; attempt++)
    expect(
      refreshModelCatalog({
        store,
        read: () => Promise.reject(new Error('down')),
        now: () => later,
      }),
    ).rejects.toThrow('down')
  await Promise.resolve()
  expect(store.state).toBe(kept)
})

test('a slower instance does not write over a newer reading', async () => {
  const store = memoryModelCatalogStore()

  await refreshModelCatalog({ store, read: reading, now: () => start })
  const winner = store.state && { ...store.state, version: 2 }
  const saved = await refreshModelCatalog({
    store,
    now: () => new Date(start.getTime() + DAILY_REFRESH_MS),
    read: () => {
      store.state = winner

      return reading()
    },
  })

  expect(saved).toBe(false)
  expect(store.state).toBe(winner)
})

test('the route answers the kept catalog, nothing before the first reading, and 404 when off', async () => {
  const store = memoryModelCatalogStore()
  const get = async (on: boolean) => {
    const app = new Hono()

    app.route(
      '/',
      createModelCatalogRoutes(
        store,
        () => on,
        () => start,
      ),
    )
    app.onError(errorHandler)

    return app.request('/')
  }

  expect(await (await get(true)).json()).toEqual({ catalog: null })
  await refreshModelCatalog({ store, read: reading, now: () => start })
  expect(await (await get(true)).json()).toEqual({
    catalog: {
      version: 1,
      readAt: start.toISOString(),
      models: [{ ...model, contextWindow: null, price: null, isNew: false, retired: false }],
    },
  })
  expect((await get(false)).status).toBe(404)
  expect(modelCatalogCapabilities(() => true)).toEqual({ modelCatalog: 1 })
  expect(modelCatalogCapabilities(() => false)).toEqual({})
})
