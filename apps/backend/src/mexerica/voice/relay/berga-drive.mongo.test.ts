// What a person lets the Berga do by voice in one call, as the database keeps it: given, taken by
// one call in one write, lapsed and ended. Against a real MongoDB; runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'

import { voicePreferenceCollection } from '../speech-voices'

import { BERGA_DRIVE_VERSION, mongoBergaDriveStore } from './berga-drive'

import type { BergaDrive } from './berga-drive'

const OWNER = new ObjectId().toHexString()
const OTHER = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const START = new Date('2026-12-18T12:00:00Z')
const at = (minutes: number) => new Date(START.getTime() + minutes * 60_000)
const drive = (change: Partial<BergaDrive> = {}): BergaDrive => ({
  version: BERGA_DRIVE_VERSION,
  teamId: TEAM,
  bots: ['bot-fixture'],
  actions: ['task'],
  grantedAt: START,
  expiresAt: at(30),
  ...change,
})

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'what the Berga may do by voice, as it is kept',
  () => {
    let deleting = false
    const store = mongoBergaDriveStore(() => Promise.resolve(deleting))

    beforeAll(connectDb)
    beforeEach(async () => {
      deleting = false
      await voicePreferenceCollection().deleteMany({ _id: { $in: [OWNER, OTHER] } })
    })
    afterAll(async () => {
      await voicePreferenceCollection().deleteMany({ _id: { $in: [OWNER, OTHER] } })
      await closeDb()
    })

    test('given, it is read back whole, beside the person’s other voice choices and no one else’s', async () => {
      await voicePreferenceCollection().insertOne({
        _id: OWNER,
        geminiTerms: { version: 1, acceptedAt: START },
        updatedAt: START,
      })
      await store.give(OWNER, drive())
      expect(await store.read(OWNER)).toEqual(drive())
      expect(await store.read(OTHER)).toBeNull()
      expect(
        (await voicePreferenceCollection().findOne({ _id: OWNER }))?.geminiTerms?.version,
      ).toBe(1)
    })

    test('two calls ask for it at once: one gets it, the other and every later call get nothing', async () => {
      await store.give(OWNER, drive())
      const taken = await Promise.all(
        ['call-1', 'call-2', 'call-3'].map((id) => store.take(OWNER, { id, teamId: TEAM }, at(1))),
      )
      const winners = taken.filter((got) => got !== null)

      expect(winners).toHaveLength(1)
      const winner = winners[0]!.callId!

      expect((await store.read(OWNER))?.callId).toBe(winner)
      // Its own call reads it again; another never does.
      expect(await store.take(OWNER, { id: winner, teamId: TEAM }, at(2))).toMatchObject({
        callId: winner,
      })
      expect(await store.take(OWNER, { id: 'call-late', teamId: TEAM }, at(2))).toBeNull()
    })

    test('lapsed, of another team, of another version or of another person: no call takes it', async () => {
      await store.give(OWNER, drive())
      expect(await store.take(OWNER, { id: 'c', teamId: TEAM }, at(30))).toBeNull()
      expect(
        await store.take(OWNER, { id: 'c', teamId: new ObjectId().toHexString() }, at(1)),
      ).toBeNull()
      expect(await store.take(OTHER, { id: 'c', teamId: TEAM }, at(1))).toBeNull()
      await store.give(OWNER, drive({ version: BERGA_DRIVE_VERSION + 1 }))
      expect(await store.take(OWNER, { id: 'c', teamId: TEAM }, at(1))).toBeNull()
      expect((await store.read(OWNER))?.callId).toBeUndefined()
    })

    test('it ends with its call, not with another, and the person takes it back whenever', async () => {
      await store.give(OWNER, drive())
      await store.take(OWNER, { id: 'call-1', teamId: TEAM }, at(1))
      await store.end(OWNER, 'call-2')
      expect(await store.read(OWNER)).not.toBeNull()
      await store.end(OWNER, 'call-1')
      expect(await store.read(OWNER)).toBeNull()
      // The rest of the person's choices stays.
      expect(await voicePreferenceCollection().countDocuments({ _id: OWNER })).toBe(1)
      await store.give(OWNER, drive())
      await store.end(OWNER)
      expect(await store.read(OWNER)).toBeNull()
    })

    test('given again, it is a new one: free for one call, with its own time', async () => {
      await store.give(OWNER, drive())
      await store.take(OWNER, { id: 'call-1', teamId: TEAM }, at(1))
      await store.give(OWNER, drive({ grantedAt: at(5), expiresAt: at(20) }))
      expect((await store.read(OWNER))?.callId).toBeUndefined()
      expect(await store.take(OWNER, { id: 'call-2', teamId: TEAM }, at(6))).toMatchObject({
        callId: 'call-2',
      })
    })

    test('an account being deleted keeps none', async () => {
      deleting = true
      await expect(store.give(OWNER, drive())).rejects.toMatchObject({
        code: 'account_deletion_pending',
      })
      expect(await voicePreferenceCollection().countDocuments({ _id: OWNER })).toBe(0)
    })
  },
)
