import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'
import { personalCredentials } from '@/models/personal-credentials'

import { catalogConnectionKey } from './connection-policy'
import {
  inheritConnectionPolicies,
  mongoConnectionPolicyStore as store,
} from './connection-policy-store'
import { closeRemovedCatalogPolicies } from './composio-removed-policies'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const teamId = new ObjectId().toHexString()
const pair = { teamId, botId: 'bot-a', connection: `personal:${new ObjectId().toHexString()}` }

describe.skipIf(!mongoEnabled)('connection policies in MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await db().collection('mexerica_connection_policies').deleteMany({ teamId })
    await closeDb()
  })

  test('two first saves of one pair: exactly one wins', async () => {
    const results = await Promise.all([
      store.save(pair, { mode: 'selected', effects: ['read'] }, 0, 'owner'),
      store.save(pair, { mode: 'all', effects: [] }, 0, 'owner'),
    ])

    expect(results.filter(Boolean)).toHaveLength(1)
    expect(await store.read(pair)).toEqual({ ...results.find(Boolean)!, revision: 1 })
  })

  test('a save over a stale revision changes nothing', async () => {
    const before = await store.read(pair)

    expect(await store.save(pair, { mode: 'all', effects: [] }, 0, 'owner')).toBeNull()
    expect(await store.save(pair, { mode: 'none', effects: [] }, 5, 'owner')).toBeNull()
    expect(await store.read(pair)).toEqual(before)
    expect(await store.save(pair, { mode: 'none', effects: [] }, 1, 'owner')).toEqual({
      mode: 'none',
      effects: [],
      revision: 2,
    })
  })

  test('each bot and connection pair is its own policy', async () => {
    expect(await store.read({ ...pair, botId: 'bot-b' })).toBeNull()
    expect(await store.read({ ...pair, teamId: new ObjectId().toHexString() })).toBeNull()
  })

  test("a Bot made by another Bot starts with its maker's choices, and only those", async () => {
    await inheritConnectionPolicies(teamId, 'bot-a', 'bot-child', 'owner')
    expect(await store.read({ ...pair, botId: 'bot-child' })).toEqual({
      mode: 'none',
      effects: [],
      revision: 1,
    })
    await inheritConnectionPolicies(teamId, 'bot-without-choices', 'bot-other-child', 'owner')
    expect(await store.read({ ...pair, botId: 'bot-other-child' })).toBeNull()
  })

  test('a removed catalog row closes its choices and those of the older record it took along', async () => {
    const moved = {
      _id: new ObjectId(),
      migratedFrom: { kind: 'personal' as const, id: new ObjectId() },
    }
    const team = {
      _id: new ObjectId(),
      migratedFrom: { kind: 'figma' as const, id: new ObjectId() },
    }
    const keys = {
      catalog: catalogConnectionKey(moved._id),
      older: `personal:${moved.migratedFrom.id.toHexString()}`,
      team: catalogConnectionKey(team._id),
      binding: `personal:${team.migratedFrom.id.toHexString()}`,
    }

    for (const connection of Object.values(keys)) {
      await store.save(
        { teamId, botId: 'bot-r', connection },
        { mode: 'all', effects: [] },
        0,
        'owner',
      )
    }
    await closeRemovedCatalogPolicies([moved, team], 'owner')
    const mode = async (connection: string) =>
      (await store.read({ teamId, botId: 'bot-r', connection }))?.mode

    expect(await mode(keys.catalog)).toBe('none')
    expect(await mode(keys.older)).toBe('none')
    expect(await mode(keys.team)).toBe('none')
    expect(await mode(keys.binding)).toBe('all')
  })

  test('an older record still there, reconnected under its id, keeps its choices', async () => {
    const moved = {
      _id: new ObjectId(),
      migratedFrom: { kind: 'personal' as const, id: new ObjectId() },
    }
    const older = `personal:${moved.migratedFrom.id.toHexString()}`

    await personalCredentials().insertOne({
      _id: moved.migratedFrom.id,
      composioAccountId: 'ca_reconnected',
    } as never)
    try {
      for (const connection of [catalogConnectionKey(moved._id), older]) {
        await store.save(
          { teamId, botId: 'bot-k', connection },
          { mode: 'all', effects: [] },
          0,
          'owner',
        )
      }
      await closeRemovedCatalogPolicies([moved], 'owner')
      const mode = async (connection: string) =>
        (await store.read({ teamId, botId: 'bot-k', connection }))?.mode

      expect(await mode(catalogConnectionKey(moved._id))).toBe('none')
      expect(await mode(older)).toBe('all')
    } finally {
      await personalCredentials().deleteOne({ _id: moved.migratedFrom.id })
    }
  })
})
