// Index creation on a real MongoDB. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Collection, MongoServerError, ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'
import { setupIndexes } from '@/models/indexes'

import { installIndexCreation, uniqueIndexes, whileStarting } from './unique-indexes'

const run = new ObjectId().toHexString()
const made: string[] = []

function fresh() {
  const name = `mexerica_index_test_${run}_${String(made.length)}`

  made.push(name)

  return db().collection(name)
}

const names = async (collection: Collection) =>
  (await collection.indexes()).map((index) => index.name).sort((a, b) => a!.localeCompare(b!))
const missing = (collection: Collection) =>
  uniqueIndexes().find((entry) => entry.collection === collection.collectionName)?.missing

describe.skipIf(!process.env.TEST_MONGODB_URI)('indexes the server creates', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await Promise.all(made.map((name) => db().collection(name).drop()))
    await closeDb()
  })

  test('indexes asked for at once on a new collection are all there', async () => {
    for (let round = 0; round < 20; round += 1) {
      const collection = fresh()

      await Promise.all([
        collection.createIndex({ a: 1 }, { name: 'a' }),
        collection.createIndex({ b: 1 }, { name: 'b', unique: true }),
        collection.createIndexes([
          { key: { c: 1 }, name: 'c' },
          { key: { d: 1 }, name: 'd', unique: true },
        ]),
      ])
      expect(await names(collection)).toEqual(['_id_', 'a', 'b', 'c', 'd'])
      expect(missing(collection)).toBeUndefined()
    }
  }, 60_000)

  test('a unique index MongoDB left out is created again', async () => {
    const collection = fresh()
    const list = collection.listIndexes.bind(collection)
    let reads = 0

    // The first answer is the one of a collection whose index was left out.
    collection.listIndexes = ((...args: Parameters<typeof list>) => {
      reads += 1

      return reads === 1 ? { toArray: () => Promise.resolve([{ name: '_id_' }]) } : list(...args)
    }) as typeof list
    await collection.createIndex({ a: 1 }, { unique: true })
    expect(reads).toBe(2)
    expect(missing(collection)).toBeUndefined()
  })

  test('repeated data stops a feature, only warns at startup, and no row is touched', async () => {
    const collection = fresh()

    await collection.insertMany([{ email: 'same' }, { email: 'same' }])
    await expect(collection.createIndex({ email: 1 }, { unique: true })).rejects.toBeInstanceOf(
      MongoServerError,
    )
    await whileStarting(() =>
      Promise.all([
        collection.createIndex({ email: 1 }, { unique: true }),
        collection.createIndex({ other: 1 }, { name: 'other' }),
      ]),
    )
    expect(missing(collection)).toBe('repeated_data')
    expect(await names(collection)).toEqual(['_id_', 'other'])
    expect(await collection.countDocuments()).toBe(2)
    await collection.deleteOne({ email: 'same' })
    await collection.createIndex({ email: 1 }, { unique: true })
    expect(missing(collection)).toBeUndefined()
  })

  test('one creation that fails does not hold the next ones', async () => {
    const collection = fresh()
    const [bad, good] = await Promise.allSettled([
      collection.createIndex({ a: 'nonsense' } as never),
      collection.createIndex({ b: 1 }, { unique: true, name: 'b' }),
    ])

    expect([bad.status, good.status]).toEqual(['rejected', 'fulfilled'])
    expect(await names(collection)).toEqual(['_id_', 'b'])
  })

  test("the server's own setup leaves no unique index out", async () => {
    installIndexCreation()
    await setupIndexes()
    const ours = uniqueIndexes().filter((entry) => !made.includes(entry.collection))

    expect(ours.length).toBeGreaterThan(100)
    expect(ours.filter((entry) => entry.missing)).toEqual([])
  }, 120_000)
})
