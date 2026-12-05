import { withTransaction } from '@/lib/db'

import { storageFiles, storageSpaces, storageUsage } from './store'

import type { StorageFile, StorageSpace } from './types'
import type { ClientSession } from 'mongodb'

export async function addUsage(userId: string, bytes: number, at: Date, session?: ClientSession) {
  await storageUsage().updateOne(
    { _id: userId },
    { $inc: { bytes }, $set: { updatedAt: at } },
    { upsert: true, session },
  )
}

/**
 * The space as it is now, read inside the caller's transaction and written too, so a payer change
 * running at the same time waits for the caller or wins first and is what the caller sees.
 */
export async function claimSpace(spaceId: string, session: ClientSession) {
  return storageSpaces().findOneAndUpdate(
    { _id: spaceId },
    { $inc: { revision: 1 } },
    { returnDocument: 'after', session },
  )
}

/**
 * Marks an upload ready and counts it for whoever pays for its space at that moment. The space is
 * written too, so a payer change running at the same time waits for this one or sees the file.
 */
export async function finishReady(
  fileId: string,
  sha256: string,
  at: Date,
): Promise<StorageFile | null> {
  let ready: StorageFile | null = null

  await withTransaction(async (session) => {
    ready = await storageFiles().findOneAndUpdate(
      { _id: fileId, state: 'uploading' },
      { $set: { state: 'ready', sha256, updatedAt: at } },
      { returnDocument: 'after', session },
    )
    if (!ready) return
    const space = await storageSpaces().findOneAndUpdate(
      { _id: ready.spaceId },
      { $inc: { revision: 1 } },
      { returnDocument: 'after', session },
    )

    if (space) await addUsage(space.payerUserId, ready.size, at, session)
  })

  return ready
}

/**
 * Deletes a trashed file's record and takes its bytes off whoever pays for its space now, in one
 * go; the space's revision makes a payer change running at the same time wait or see it.
 */
export async function removeTrashed(fileId: string, at: Date) {
  await withTransaction(async (session) => {
    const removed = await storageFiles().findOneAndDelete(
      { _id: fileId, trashedAt: { $exists: true } },
      { session },
    )

    if (removed?.state !== 'ready') return
    const space = await storageSpaces().findOneAndUpdate(
      { _id: removed.spaceId },
      { $inc: { revision: 1 } },
      { returnDocument: 'after', session },
    )

    if (space) await addUsage(space.payerUserId, -removed.size, at, session)
  })
}

/**
 * The owner changed since the space was made (a group or team handed over): the space and the
 * bytes it holds move to the new one, in one go, by whoever wins the swap.
 */
export async function movePayer(space: StorageSpace, payerUserId: string, at: Date) {
  let moved: StorageSpace | null = null

  await withTransaction(async (session) => {
    moved = await storageSpaces().findOneAndUpdate(
      { _id: space._id, payerUserId: space.payerUserId },
      { $set: { payerUserId, updatedAt: at }, $inc: { revision: 1 } },
      { returnDocument: 'after', session },
    )
    if (!moved) return
    const [held] = await storageFiles()
      .aggregate<{ bytes: number }>(
        [
          { $match: { spaceId: space._id, state: 'ready' } },
          { $group: { _id: null, bytes: { $sum: '$size' } } },
        ],
        { session },
      )
      .toArray()
    const bytes = held?.bytes ?? 0

    if (bytes > 0) {
      await addUsage(space.payerUserId, -bytes, at, session)
      await addUsage(payerUserId, bytes, at, session)
    }
  })

  return moved ?? (await storageSpaces().findOne({ _id: space._id })) ?? space
}
