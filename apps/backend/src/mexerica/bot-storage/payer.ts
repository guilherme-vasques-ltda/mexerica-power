import { storageFiles, storageSpaces, storageUsage } from './store'

import type { StorageSpace } from './types'

export async function addUsage(userId: string, bytes: number, at: Date) {
  await storageUsage().updateOne(
    { _id: userId },
    { $inc: { bytes }, $set: { updatedAt: at } },
    { upsert: true },
  )
}

/**
 * The owner changed since the space was made (a group or team handed over): the space and the
 * bytes it holds move to the new one, once, by whoever wins the swap.
 */
export async function movePayer(space: StorageSpace, payerUserId: string, at: Date) {
  const moved = await storageSpaces().findOneAndUpdate(
    { _id: space._id, payerUserId: space.payerUserId },
    { $set: { payerUserId, updatedAt: at } },
    { returnDocument: 'after' },
  )

  if (!moved) return (await storageSpaces().findOne({ _id: space._id })) ?? space
  const [held] = await storageFiles()
    .aggregate<{ bytes: number }>([
      { $match: { spaceId: space._id, state: 'ready' } },
      { $group: { _id: null, bytes: { $sum: '$size' } } },
    ])
    .toArray()
  const bytes = held?.bytes ?? 0

  if (bytes > 0) {
    await addUsage(space.payerUserId, -bytes, at)
    await addUsage(payerUserId, bytes, at)
  }

  return moved
}
