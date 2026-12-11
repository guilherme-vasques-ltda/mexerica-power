import { beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { real } from '@/lib/test/doubles/file-transfer-service'
import { useModels } from '@/lib/test/doubles/models'
import { useStorage } from '@/lib/test/doubles/storage'

const teamId = new ObjectId()
const groupId = new ObjectId()
let deliveredAt: Date | undefined
let itemStatus = 'ready'
let deletedKeys: string[] = []
let deleteFails = false
let claimMatched = 1

useModels({
  fileTransferGroups: () => ({
    findOne: async () => ({
      _id: groupId,
      teamId,
      userId: 'user',
      direction: 'upload',
      status: 'ready',
      ...(deliveredAt ? { deliveredAt } : {}),
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    }),
    updateOne: async () => ({ matchedCount: claimMatched, modifiedCount: claimMatched }),
    insertOne: async () => ({}),
  }),
  fileTransferAdmissions: () => ({ updateOne: async () => ({ modifiedCount: 1 }) }),
  fileTransferItems: () => ({
    find: () => ({
      toArray: async () => [
        {
          _id: new ObjectId(),
          groupId,
          teamId,
          fileName: 'foto.jpg',
          declaredSize: 10,
          status: itemStatus,
          bucket: 'test',
          region: 'test',
          objectKey: 'transfers/x',
        },
      ],
    }),
    updateOne: async () => ({ modifiedCount: 1 }),
    insertMany: async () => ({}),
  }),
})

useStorage({
  getStorageProvider: () => ({
    id: 'test',
    bucket: 'test',
    region: 'test',
    presignUpload: async () => ({ url: 'https://upload.test', expiresAt: new Date() }),
    presignDownload: async () => ({ url: 'https://download.test', expiresAt: new Date() }),
    headObject: async () => ({ size: 10, contentType: null }),
    deleteObject: async (ref: { key: string }) => {
      if (deleteFails) throw new Error('delete unavailable')
      deletedKeys.push(ref.key)
    },
  }),
})

beforeEach(() => {
  deliveredAt = undefined
  itemStatus = 'ready'
  deletedKeys = []
  deleteFails = false
  claimMatched = 1
})

test('delivery confirmation deletes the temporary objects once', async () => {
  const result = await real.confirmDelivery({ teamId, userId: 'user' }, groupId.toHexString())

  expect(result.deleted).toBe(1)
  expect(result.deleteFailed).toBe(0)
  expect(deletedKeys).toEqual(['transfers/x'])
  expect(result.deliveredAt).toBeTruthy()
})

test('a group already delivered deletes nothing again', async () => {
  deliveredAt = new Date()

  const result = await real.confirmDelivery({ teamId, userId: 'user' }, groupId.toHexString())

  expect(result.deleted).toBe(0)
  expect(result.deleteFailed).toBe(0)
  expect(deletedKeys).toEqual([])
})

test('a group with nothing ready is not stamped delivered', async () => {
  itemStatus = 'pending'

  const result = await real.confirmDelivery({ teamId, userId: 'user' }, groupId.toHexString())

  expect(result.deleted).toBe(0)
  expect(result.deliveredAt).toBeUndefined()
  expect(deletedKeys).toEqual([])
})

test('a lost claim race deletes nothing', async () => {
  claimMatched = 0

  const result = await real.confirmDelivery({ teamId, userId: 'user' }, groupId.toHexString())

  expect(result.deleted).toBe(0)
  expect(deletedKeys).toEqual([])
})

test('a failed delete is reported, not hidden, and the stamp still lands', async () => {
  deleteFails = true

  const result = await real.confirmDelivery({ teamId, userId: 'user' }, groupId.toHexString())

  expect(result.deleteFailed).toBe(1)
  expect(result.deleted).toBe(0)
  expect(result.deliveredAt).toBeTruthy()
})
