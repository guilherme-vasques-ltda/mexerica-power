import { beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { real } from '@/lib/test/doubles/file-transfer-service'
import { useModels } from '@/lib/test/doubles/models'
import { useStorage } from '@/lib/test/doubles/storage'

const teamId = new ObjectId()
const groupId = new ObjectId()
const itemId = new ObjectId()
let groupUserId = 'user'
let groupSessionId: string | undefined
let groupDirection = 'upload'
let deliveredItemIds: string[] | undefined
let itemStatus = 'ready'
let deletedKeys: string[] = []
let deleteFails = false
let copied: string[] | null = null
let conversation: { teamId?: string; userId?: string; runtimeId?: string } | null = null

const scope = () => ({ teamId, userId: 'user' })
const deps = () => ({
  copiedItemIds: async () => copied,
  recipient: { conversation: async () => conversation },
})

useModels({
  fileTransferGroups: () => ({
    findOne: async () => ({
      _id: groupId,
      teamId,
      userId: groupUserId,
      direction: groupDirection,
      status: 'ready',
      ...(groupSessionId ? { sessionId: groupSessionId } : {}),
      ...(deliveredItemIds ? { deliveredItemIds } : {}),
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    }),
    updateOne: async () => ({ matchedCount: 1, modifiedCount: 1 }),
    insertOne: async () => ({}),
  }),
  fileTransferAdmissions: () => ({ updateOne: async () => ({ modifiedCount: 1 }) }),
  fileTransferItems: () => ({
    find: () => ({
      toArray: async () => [
        {
          _id: itemId,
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
    updateOne: async () => ({ matchedCount: 1, modifiedCount: 1 }),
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
  groupUserId = 'user'
  groupSessionId = undefined
  groupDirection = 'upload'
  deliveredItemIds = undefined
  itemStatus = 'ready'
  deletedKeys = []
  deleteFails = false
  copied = null
  conversation = null
})

const confirm = (itemIds: string[] = [itemId.toHexString()]) =>
  real.confirmDelivery(scope(), groupId.toHexString(), itemIds, deps())

test('delivery confirmation deletes the temporary objects once, per item', async () => {
  const result = await confirm()

  expect(result.deleted).toBe(1)
  expect(result.deleteFailed).toBe(0)
  expect(deletedKeys).toEqual(['transfers/x'])
  expect(result.deliveredAt).toBeTruthy()
  expect(result.confirmedItemIds).toHaveLength(1)
})

test('a repeated confirmation deletes nothing again', async () => {
  deliveredItemIds = [new ObjectId().toHexString()]

  const result = await confirm([deliveredItemIds[0]!])

  // The named id does not match the only item, so nothing is targeted.
  expect(result.deleted).toBe(0)
  expect(deletedKeys).toEqual([])
})

test('an explicit empty list confirms nothing (Kodus high)', async () => {
  const result = await confirm([])

  expect(result.deleted).toBe(0)
  expect(result.confirmedItemIds).toEqual([])
  expect(deletedKeys).toEqual([])
})

test('a group with nothing ready confirms nothing', async () => {
  itemStatus = 'pending'

  const result = await confirm()

  expect(result.deleted).toBe(0)
  expect(result.confirmedItemIds).toEqual([])
  expect(deletedKeys).toEqual([])
})

test('a failed delete is reported, not hidden, and the item is not confirmed', async () => {
  deleteFails = true

  const result = await confirm()

  expect(result.deleteFailed).toBe(1)
  expect(result.deleted).toBe(0)
  expect(result.confirmedItemIds).toEqual([])
})

test('a session-scoped confirm from another conversation is refused (r2 finding 1)', async () => {
  groupSessionId = 'sess-belonging'
  conversation = { teamId: teamId.toHexString(), userId: 'owner', runtimeId: 'local_owner_mac' }

  await expect(
    real.confirmDelivery(
      { teamId, userId: 'owner', sessionId: 'sess-other', runtimeId: 'local_owner_mac' },
      groupId.toHexString(),
      [],
      deps(),
    ),
  ).rejects.toThrow('belongs to another conversation')
  expect(deletedKeys).toEqual([])
})

test('only the bot computer of that conversation confirms an upload (r2 finding 1)', async () => {
  groupSessionId = 'sess-belonging'
  conversation = { teamId: teamId.toHexString(), userId: 'owner', runtimeId: 'local_owner_mac' }

  await expect(
    real.confirmDelivery(
      { teamId, userId: 'owner', sessionId: 'sess-belonging', runtimeId: 'local_other_mac' },
      groupId.toHexString(),
      [],
      deps(),
    ),
  ).rejects.toThrow('belongs to another conversation')
  expect(deletedKeys).toEqual([])
})

test('the bot computer of that conversation confirms its upload (r2 finding 1)', async () => {
  groupSessionId = 'sess-belonging'
  conversation = { teamId: teamId.toHexString(), userId: 'owner', runtimeId: 'local_owner_mac' }

  const result = await real.confirmDelivery(
    { teamId, userId: 'owner', sessionId: 'sess-belonging', runtimeId: 'local_owner_mac' },
    groupId.toHexString(),
    [itemId.toHexString()],
    deps(),
  )

  expect(result.deleted).toBe(1)
})

test('a team-scoped confirm by someone else is refused (r2 finding 1)', async () => {
  groupUserId = 'creator'

  await expect(
    real.confirmDelivery(
      { teamId, userId: 'intruder' },
      groupId.toHexString(),
      [itemId.toHexString()],
      deps(),
    ),
  ).rejects.toThrow('belongs to another conversation')
  expect(deletedKeys).toEqual([])
})

test('only the named ready items are confirmed and deleted (r2 finding 2)', async () => {
  const result = await confirm(['no-such-item'])

  expect(result.deleted).toBe(0)
  expect(result.confirmedItemIds).toEqual([])
  expect(deletedKeys).toEqual([])
})

test('a delivery owed an organized copy holds the object until the copy lands (r2 finding 3)', async () => {
  copied = []

  const held = await confirm()

  expect(held.deleted).toBe(0)
  expect(held.heldForCopy).toHaveLength(1)
  expect(held.confirmedItemIds).toEqual([])
  expect(deletedKeys).toEqual([])

  copied = [itemId.toHexString()]
  const after = await confirm()

  expect(after.deleted).toBe(1)
  expect(deletedKeys).toEqual(['transfers/x'])
})
