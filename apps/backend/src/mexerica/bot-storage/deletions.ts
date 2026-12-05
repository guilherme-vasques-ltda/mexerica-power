import { randomUUID } from 'node:crypto'

import { BotStorageError } from './files'
import { storageDeletions, storageFiles } from './store'
import { deleteForever, trashFile } from './trash'

import type { BotStorageContext } from './files'
import type { StorageSpace } from './types'

/** A bot's request to delete files for good, which only the person can confirm. */
export type StorageDeletion = {
  _id: string
  spaceId: string
  fileIds: string[]
  bytes: number
  reason: string
  /** Who paid for the space, and whose bucket held it, when asked: the reason goes with them. */
  payerUserId?: string
  connectionId?: string
  createdAt: Date
  expiresAt: Date
  /** Set once the person said yes: the request can then only be finished, never dismissed. */
  confirmedAt?: Date
}

const DAY_MS = 86_400_000

export const MAX_DELETION_FILES = 100

export async function requestDeletion(
  space: StorageSpace,
  fileIds: string[],
  reason: string,
  at = new Date(),
): Promise<StorageDeletion> {
  const unique = [...new Set(fileIds)]
  const files = await storageFiles()
    .find({ _id: { $in: unique }, spaceId: space._id, state: { $in: ['ready', 'unavailable'] } })
    .project<{ _id: string; size: number }>({ size: 1 })
    .toArray()

  if (files.length === 0) throw new BotStorageError(404, 'not_found', 'File not found')
  const deletion: StorageDeletion = {
    _id: randomUUID(),
    spaceId: space._id,
    fileIds: files.map((file) => file._id),
    bytes: files.reduce((sum, file) => sum + file.size, 0),
    reason,
    payerUserId: space.payerUserId,
    ...('connectionId' in space.location && space.location.connectionId
      ? { connectionId: space.location.connectionId }
      : {}),
    createdAt: at,
    expiresAt: new Date(at.getTime() + DAY_MS),
  }

  await storageDeletions().insertOne(deletion)

  return deletion
}

export async function openDeletions(space: StorageSpace, at = new Date()) {
  const open = await storageDeletions()
    .find({ spaceId: space._id, expiresAt: { $gt: at } })
    .sort({ createdAt: -1 })
    .limit(50)
    .toArray()

  return open.map((deletion) => ({
    id: deletion._id,
    fileIds: deletion.fileIds,
    bytes: deletion.bytes,
    reason: deletion.reason,
    createdAt: deletion.createdAt.toISOString(),
    expiresAt: deletion.expiresAt.toISOString(),
    ...(deletion.confirmedAt ? { confirmed: true } : {}),
  }))
}

/**
 * The person's yes: every file of the request still in the space is deleted for good. The request
 * closes only after the last one, so a confirmation cut half way can simply be sent again.
 */
export async function confirmDeletion(ctx: BotStorageContext, space: StorageSpace, id: string) {
  const at = (ctx.now ?? (() => new Date()))()
  const deletion = await storageDeletions().findOneAndUpdate(
    { _id: id, spaceId: space._id, expiresAt: { $gt: at } },
    { $set: { confirmedAt: at } },
  )

  if (!deletion) throw new BotStorageError(404, 'not_found', 'This request is no longer open')
  let deleted = 0
  let busy = false

  for (const file of await storageFiles()
    .find({ _id: { $in: deletion.fileIds }, spaceId: space._id })
    .toArray()) {
    try {
      await deleteForever(ctx, await trashFile(ctx, file))
      deleted++
    } catch (error) {
      // Another confirmation is already deleting this one.
      if (!(error instanceof BotStorageError && error.code === 'storage_being_deleted')) throw error
      busy = true
    }
  }
  if (!busy) await storageDeletions().deleteOne({ _id: deletion._id })

  return { deleted }
}

export async function dismissDeletion(space: StorageSpace, id: string) {
  const removed = await storageDeletions().deleteOne({
    _id: id,
    spaceId: space._id,
    confirmedAt: { $exists: false },
  })

  if (removed.deletedCount > 0) return
  if (await storageDeletions().countDocuments({ _id: id, spaceId: space._id }, { limit: 1 }))
    throw new BotStorageError(
      409,
      'storage_deletion_confirmed',
      'This request is already confirmed',
    )
  throw new BotStorageError(404, 'not_found', 'This request is no longer open')
}
