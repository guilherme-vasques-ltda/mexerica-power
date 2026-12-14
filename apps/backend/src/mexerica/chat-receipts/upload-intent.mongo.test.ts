import { afterAll, beforeAll, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'

import { closeDb, connectDb, db, withTransaction } from '@/lib/db'
import { MongoServerError } from 'mongodb'

import type { UploadScope } from './upload-contract'

const enabled = Boolean(process.env.TEST_MONGODB_URI)
const rows = () =>
  db().collection<{ _id: string; group: string; digest: string }>('upload_contract_fixture')
const groups = () => db().collection<{ _id: string }>('upload_contract_group_fixture')

beforeAll(async () => {
  if (enabled) await connectDb()
})

afterAll(async () => {
  if (!enabled) return
  await rows().deleteMany({})
  await groups().deleteMany({})
  await closeDb()
})

test.skipIf(!enabled)(
  'simulated concurrent creates atomically bind one group to the same scoped immutable intent',
  async () => {
    const { fingerprintUploadIntent: digest } = await import('./upload-contract')
    const scope: UploadScope = {
      account: 'member',
      owner: 'owner',
      team: 'team',
      conversation: 'chat',
    }
    const _id = randomUUID()
    const key = Buffer.alloc(32, 7)
    const original = { length: 8, sha256: 'a'.repeat(64) }
    const other = { length: 8, sha256: 'b'.repeat(64) }
    const tryCreate = async (intent: typeof original) => {
      const candidate = { _id, group: randomUUID(), digest: digest(scope, _id, intent, key, 1) }

      try {
        await withTransaction(async (session) => {
          await rows().insertOne(candidate, { session })
          await groups().insertOne({ _id: candidate.group }, { session })
        })

        return candidate.group
      } catch (error) {
        if (!(error instanceof MongoServerError) || error.code !== 11000) throw error
      }
      const found = await rows().findOne({ _id })

      return found?.digest === candidate.digest ? found.group : 'conflict'
    }
    const same = await Promise.all([tryCreate(original), tryCreate(original)])

    expect(new Set(same).size).toBe(1)
    expect(await groups().countDocuments()).toBe(1)
    expect(await tryCreate(other)).toBe('conflict')
    expect(digest({ ...scope, account: 'other' }, _id, original, key, 1)).not.toBe(
      digest(scope, _id, original, key, 1),
    )
    expect(digest(scope, _id, original, key, 2)).not.toBe(digest(scope, _id, original, key, 1))
  },
)
