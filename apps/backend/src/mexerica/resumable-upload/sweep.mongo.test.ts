import { afterAll, beforeAll, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { createTransfer } from '@/lib/file-transfer/service'
import { objectKey } from '@/lib/file-transfer/service-shared'
import { useStorage } from '@/lib/test/doubles/storage'
import { fileTransferAdmissions, fileTransferGroups, fileTransferItems } from '@/models'

import { dropUnfinishedUploads } from './sweep'

import type { StorageProvider } from '@/lib/storage'

const teamId = new ObjectId()
const TTL_MS = config.fileTransfer.ttlSeconds * 1000
const MINUTE = 60_000
const link = async () => ({ url: 'https://store.test', expiresAt: new Date() })

/** Upload id to its key and start. */
let open = new Map<string, { key: string; startedAt: Date }>()
let refuses = new Set<string>()

const provider: StorageProvider = {
  id: 'test',
  bucket: 'test',
  region: 'test',
  presignUpload: link,
  presignDownload: link,
  headObject: async () => null,
  deleteObject: async () => {},
  openUploads: async (prefix) =>
    [...open]
      .filter(([, { key }]) => key.startsWith(prefix))
      .map(([uploadId, upload]) => ({ uploadId, ...upload })),
  abortParts: async (_ref, uploadId) => {
    if (refuses.has(uploadId)) throw new Error('refused')
    open.delete(uploadId)
  },
}

useStorage({ getStorageProvider: () => provider })

beforeAll(async () => {
  if (process.env.TEST_MONGODB_URI) await connectDb()
})
afterAll(async () => {
  if (!process.env.TEST_MONGODB_URI) return
  await fileTransferGroups().deleteMany({ teamId })
  await fileTransferItems().deleteMany({ teamId })
  await fileTransferAdmissions().deleteMany({ _id: { $regex: `^${teamId.toHexString()}` } })
  await closeDb()
})

const gone = () => objectKey(teamId, new ObjectId(), new ObjectId())

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'parts go once no transfer can still use them, and only those',
  async () => {
    const now = new Date()
    const old = new Date(now.getTime() - TTL_MS - MINUTE)
    const { groupId, files } = await createTransfer({ teamId, userId: 'owner' }, 'upload', [
      { fileName: 'video.mp4', size: 20_000_000 },
    ])
    const kept = objectKey(teamId, new ObjectId(groupId), new ObjectId(files[0]!.id))

    refuses = new Set(['refused'])
    open = new Map([
      ['refused', { key: gone(), startedAt: old }],
      ['orphan', { key: gone(), startedAt: old }],
      ['kept', { key: kept, startedAt: old }],
      // Another server on this bucket may own it: its row would not be found here.
      ['recent', { key: gone(), startedAt: new Date(now.getTime() - TTL_MS + MINUTE) }],
      ['foreign', { key: 'transfers/backup.zip', startedAt: old }],
      ['elsewhere', { key: 'skills/a', startedAt: old }],
    ])
    expect(await dropUnfinishedUploads(provider, now)).toBe(1)
    expect([...open.keys()]).toEqual(['refused', 'kept', 'recent', 'foreign', 'elsewhere'])

    // The transfer expired, and the store answers again: the next pass takes what was left.
    refuses = new Set()
    expect(await dropUnfinishedUploads(provider, new Date(now.getTime() + TTL_MS + MINUTE))).toBe(3)
    expect([...open.keys()]).toEqual(['foreign', 'elsewhere'])
  },
)

test('a store that cannot list its uploads is left alone', async () => {
  expect(await dropUnfinishedUploads({ ...provider, openUploads: undefined })).toBe(0)
})
