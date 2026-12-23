import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb, db } from '@/lib/db'

import { mongoCatalogStore } from './composio-catalog-store'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)

describe.skipIf(!mongoEnabled)('the stored catalog with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    await db().collection('mexerica_composio_catalog').deleteMany({})
    await db().collection('mexerica_composio_catalog_logos').deleteMany({})
  })

  afterAll(async () => {
    await db().collection('mexerica_composio_catalog').deleteMany({})
    await db().collection('mexerica_composio_catalog_logos').deleteMany({})
    await closeDb()
  })

  test('keeps the catalog and its logos, and one lease at a time', async () => {
    const store = mongoCatalogStore()
    const now = new Date('2026-12-18T12:00:00Z')
    const later = new Date(now.getTime() + 60_000)

    expect(await store.read()).toBeNull()
    const row = {
      slug: 'notion',
      name: 'Notion',
      type: 'native' as const,
      meta: { description: 'Docs', logo: 'https://logos.composio.dev/api/notion', categories: [] },
    }

    await store.save([row], now)
    await store.saveLogo(
      'notion',
      {
        url: row.meta.logo,
        version: 'v1',
        contentType: 'image/svg+xml',
        data: new TextEncoder().encode('<svg/>'),
        tone: 'light',
      },
      now,
    )
    const kept = await store.read()

    expect(kept?.rows).toEqual([row])
    expect(kept?.readAt).toEqual(now)
    expect([...(kept?.logos ?? [])]).toEqual([['notion', 'v1']])
    expect([...(kept?.tones ?? [])]).toEqual([['notion', 'light']])
    expect(new TextDecoder().decode((await store.readLogo('notion'))?.data)).toBe('<svg/>')
    expect([...(await store.logoSources())]).toEqual([['notion', row.meta.logo]])
    await db()
      .collection('mexerica_composio_catalog_logos')
      .updateOne({}, { $unset: { tone: 1 } })
    expect([...(await store.logoSources())]).toEqual([])
    expect((await store.readLogo('notion'))?.version).toBe('v1')

    expect(await store.claim(now, later)).toBe(true)
    expect(await store.claim(now, later)).toBe(false)
    expect(await store.claim(later, new Date(later.getTime() + 1))).toBe(true)
    await store.release()
    expect(await store.claim(now, later)).toBe(true)
    await store.release()

    await store.dropLogos([])
    expect(await store.readLogo('notion')).toBeNull()
  })
})
