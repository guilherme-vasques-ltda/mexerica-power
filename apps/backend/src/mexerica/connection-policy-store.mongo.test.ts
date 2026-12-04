import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'

import {
  inheritConnectionPolicies,
  mongoConnectionPolicyStore as store,
} from './connection-policy-store'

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
})
