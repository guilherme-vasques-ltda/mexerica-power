// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { db, closeDb, connectDb } from '@/lib/db'

import { listAutoLearnedIngestItems, getFlatMemoryIngestItemById } from './records-api'
import { getMemoryRecord, searchMemoryRecords } from './store'
import { setupPersonalRecallIndex } from './store/indexes'

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'Native recall in Portuguese and old chat details',
  () => {
    const account = new ObjectId().toHexString()
    const team = new ObjectId().toHexString()
    const bot = crypto.randomUUID()
    const own = new ObjectId()
    const other = new ObjectId()

    beforeAll(async () => {
      if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
        throw new Error('Use an isolated Mongo test database')
      await connectDb()
      await setupPersonalRecallIndex()
      const base = {
        ownerUserId: account,
        teamId: team,
        scope: 'personal',
        conversationId: bot,
        source: 'auto_ingest',
        text: 'Reuniões anuais',
        type: 'fact',
        categories: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      }

      await db()
        .collection('agent_memories')
        .insertMany([
          { ...base, _id: own },
          { ...base, _id: other, teamId: crypto.randomUUID() },
          { ...base, teamId: null },
          { ...base, restrictedToSessionId: 'elsewhere' },
          { ...base, disabledAt: new Date() },
        ])
    })
    afterAll(async () => {
      await db().collection('agent_memories').deleteMany({ ownerUserId: account })
      await closeDb()
    })
    test('finds an inflected term without crossing a team, a bot, or a tombstone', async () => {
      const rows = await searchMemoryRecords(account, team, 'reunião', 8, { sessionId: bot })

      expect(rows.map((row) => row._id.toHexString())).toEqual([own.toHexString()])
      expect(await getMemoryRecord(other.toHexString(), account, team, bot)).toBeNull()
    })
    test('legacy learned and saved chips follow the same owner, team and session rules', async () => {
      const chips = await listAutoLearnedIngestItems(account, team, bot)

      expect(chips.map((chip) => chip.id)).toEqual([own.toHexString()])
      expect(await getFlatMemoryIngestItemById(account, team, bot, other.toHexString())).toBeNull()
      expect(await getFlatMemoryIngestItemById(account, null, bot, own.toHexString())).toBeNull()
      expect((await getFlatMemoryIngestItemById(account, team, bot, own.toHexString()))?.id).toBe(
        own.toHexString(),
      )
    })
  },
)
