import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'

import { mayRing } from './ring'

const hasMongo = Boolean(
  process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI === config.mongoUri,
)

describe.skipIf(!hasMongo)('whether a push may ring, with MongoDB', () => {
  const savedDb = config.mongoDb
  const testDb = `nuphos_test_ring_${new ObjectId().toHexString()}`
  const ana = new ObjectId().toHexString()
  const bia = new ObjectId().toHexString()

  beforeAll(async () => {
    await closeDb()
    Object.assign(config, { mongoDb: testDb })
    await connectDb()
  })

  afterAll(async () => {
    if (db().databaseName === testDb) await db().dropDatabase()
    await closeDb()
    Object.assign(config, { mongoDb: savedDb })
  })

  test("a saved silence holds that person's routine pushes and nobody else's", async () => {
    await db()
      .collection('mexerica_notice_silence_v1')
      .insertOne({ _id: new ObjectId(ana), until: 'manual' })

    expect(await mayRing(ana, 'finished')).toBe(false)
    expect(await mayRing(ana, 'needs_you')).toBe(true)
    expect(await mayRing(ana, 'security')).toBe(true)
    expect(await mayRing(bia, 'finished')).toBe(true)
  })

  test('a silence that cannot be read never swallows a push', async () => {
    await closeDb()
    expect(await mayRing(ana, 'finished')).toBe(true)
    await connectDb()
    expect(await mayRing(ana, 'finished')).toBe(false)
  })
})
