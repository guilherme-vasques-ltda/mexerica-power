import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'

import { eraseAccountImages, imageChoiceCollection, mongoImageChoiceStore } from './store'
import { falPassCollection, falRequestCollection, mongoFalRelayStore } from './relay-store'

import type { FalPass } from './relay-store'

const id = () => new ObjectId().toHexString()
const kept = () => Promise.resolve(false)

describe.skipIf(!process.env.TEST_MONGODB_URI)('fal.ai passes with MongoDB', () => {
  const ownerUserId = id()
  const store = mongoFalRelayStore()
  const of = { teamId: id(), botId: `bot-${id()}`, ownerUserId }
  const later = new Date(Date.now() + 60_000)

  beforeAll(connectDb)
  afterAll(async () => {
    await eraseAccountImages(ownerUserId)
    await closeDb()
  })

  const batch = (): FalPass => ({
    _id: id(),
    ...of,
    turnKey: 't',
    digests: ['d'],
    batchId: id(),
    state: 'waiting',
    items: [],
    validUntil: later,
    purgeAt: later,
  })
  const item = { digest: 'd', endpoint: 'a/b', prompt: 'p', settings: [], files: 0, costMicros: 1 }

  test('a batch takes each request once, and one decision of many at once', async () => {
    const pass = batch()
    const { batchId } = pass

    await store.give(pass)
    await Promise.all(Array.from({ length: 8 }, () => store.show(pass._id, item)))
    expect((await store.batch(batchId))?.items).toEqual([item])
    expect(await store.decide(batchId, 'approved', later)).toBeNull()
    const decided = await Promise.all(
      (['approved', 'refused', 'approved', 'refused'] as const).map((state) =>
        store.decide(batchId, state, new Date()),
      ),
    )
    const [won] = decided.filter(Boolean)

    expect(decided.filter(Boolean)).toHaveLength(1)
    expect((await store.batch(batchId))?.state).toBe(won!.state)
    await store.show(pass._id, { ...item, digest: 'late' })
    expect((await store.batch(batchId))?.items).toHaveLength(1)
  })

  test('a new batch closes the one still waiting; a pass that only follows does not', async () => {
    const [first, follows, second] = [batch(), { ...batch(), digests: [] }, batch()]

    await store.give(first)
    await store.give({ ...follows, state: 'approved' })
    expect((await store.batch(first.batchId))?.state).toBe('waiting')
    await store.give(second)
    expect((await store.batch(first.batchId))?.state).toBe('replaced')
    expect((await store.batch(second.batchId))?.state).toBe('waiting')
  })

  test('of two batches asked for at once, one stays open', async () => {
    for (let round = 0; round < 10; round++) {
      const botId = `bot-${id()}`
      const pair = [batch(), batch()].map((pass) => ({ ...pass, botId }))

      await Promise.all(pair.map((pass) => store.give(pass)))
      const states = await Promise.all(
        pair.map(async ({ batchId }) => (await store.batch(batchId))?.state),
      )

      expect(new Set(states)).toEqual(new Set(['replaced', 'waiting']))
    }
  })

  test('a pass is read until it expires', async () => {
    const pass = batch()

    await store.give(pass)
    expect(await store.pass(pass._id, new Date())).toEqual(pass)
    expect(await store.pass(pass._id, later)).toBeNull()
  })

  test('of many sends at once one goes out, and only its Bot finds it', async () => {
    const sent = { _id: id(), ...of, app: 'a/b', purgeAt: later }
    const begun = await Promise.all(Array.from({ length: 8 }, () => store.begin({ ...sent })))

    expect(begun.filter(Boolean)).toHaveLength(1)
    await store.accepted(sent._id, 'request-1')
    // One that fal.ai took is never forgotten, so it is never sent again.
    await store.unsent(sent._id)
    expect(await store.begin({ ...sent })).toBe(false)
    expect((await store.sent(of.botId, 'request-1'))?._id).toBe(sent._id)
    expect(await store.sent('another-bot', 'request-1')).toBeNull()
  })

  test('letting a Bot create images and letting it send requests are two lists', async () => {
    const images = mongoImageChoiceStore(kept)
    const relay = mongoImageChoiceStore(kept, 'relayBots')

    await images.allowBot(ownerUserId, 'b1', true)
    expect(await relay.bots(ownerUserId)).toEqual([])
    await relay.allowBot(ownerUserId, 'b2', true)
    await images.allowBot(ownerUserId, 'b1', false)
    expect([await images.bots(ownerUserId), await relay.bots(ownerUserId)]).toEqual([[], ['b2']])
  })

  test('the account takes all of it', async () => {
    await eraseAccountImages(ownerUserId)
    expect(await falPassCollection().countDocuments({ ownerUserId })).toBe(0)
    expect(await falRequestCollection().countDocuments({ ownerUserId })).toBe(0)
    expect(await imageChoiceCollection().countDocuments({ _id: ownerUserId })).toBe(0)
  })
})
