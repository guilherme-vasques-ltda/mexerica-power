import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'

import { eraseAccountImages, imageChoiceCollection, mongoImageChoiceStore } from './store'
import { falPassCollection, falRequestCollection, mongoFalRelayStore } from './relay-store'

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

  test('a pass is read until it expires', async () => {
    const pass = { _id: id(), ...of, turnKey: 't', digests: ['d'], expiresAt: later }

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
