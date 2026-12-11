import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'

import { botSections, mongoBotSectionsStore as store } from './sections-store'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId().toHexString()
const alice = new ObjectId().toHexString()
const at = new Date('2026-12-11T12:00:00Z')
const shop = { id: 'shop', name: 'Loja', collapsed: false, sessionIds: ['bot-1'] }

describe.skipIf(!mongoEnabled)('Sessions in Mongo', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await botSections().deleteMany({ teamId: team })
    await closeDb()
  })

  test('one document per person and team, guarded by its revision', async () => {
    expect(await store.read(team, alice)).toBeNull()

    const first = await store.replace(team, alice, 0, [shop], at)

    expect(first?.revision).toBe(1)
    expect(await store.replace(team, alice, 0, [], at)).toBeNull()

    const second = await store.replace(team, alice, 1, [{ ...shop, collapsed: true }], at)

    expect(second?.revision).toBe(2)
    expect(await store.replace(team, alice, 1, [], at)).toBeNull()
    expect((await store.read(team, alice))?.sections).toEqual([{ ...shop, collapsed: true }])
    expect(await botSections().countDocuments({ teamId: team, userId: alice })).toBe(1)
  })

  test('two devices creating at once leave one document', async () => {
    const bob = new ObjectId().toHexString()
    const results = await Promise.all([
      store.replace(team, bob, 0, [shop], at),
      store.replace(team, bob, 0, [], at),
    ])

    expect(results.filter(Boolean)).toHaveLength(1)
    expect(await botSections().countDocuments({ teamId: team, userId: bob })).toBe(1)
  })
})
