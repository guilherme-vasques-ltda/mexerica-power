import { BotStorageError } from './errors'
import { storageQuotas, storageUsage } from './store'

import type { StorageFile, StorageLocation } from './types'

/** Files in a person's own bucket are theirs to pay for; only the operator's places count. */
export const counts = (location: StorageLocation) => location.provider !== 's3'

export async function addUsage(userId: string, bytes: number, at: Date) {
  await storageUsage().updateOne(
    { _id: userId },
    { $inc: { bytes }, $set: { updatedAt: at } },
    { upsert: true },
  )
}

/** A person's limit: their quota when one was set, else what the operator gives for free. */
export async function limitFor(userId: string, fallback: number | null): Promise<number | null> {
  const quota = await storageQuotas().findOne({ _id: userId })

  return quota ? quota.limitBytes : fallback
}

/**
 * Holds room for a file before its upload link goes out. The check and the hold are one write,
 * so two uploads at once never both pass a limit only one of them fits in.
 */
export async function reserve(userId: string, size: number, limit: number | null, at: Date) {
  await storageUsage().updateOne(
    { _id: userId },
    { $setOnInsert: { bytes: 0, reserved: 0, updatedAt: at } },
    { upsert: true },
  )
  const fits =
    limit === null
      ? {}
      : {
          $expr: {
            $lte: [
              { $add: [{ $ifNull: ['$bytes', 0] }, { $ifNull: ['$reserved', 0] }, size] },
              limit,
            ],
          },
        }
  const held = await storageUsage().updateOne(
    { _id: userId, ...fits },
    { $inc: { reserved: size }, $set: { updatedAt: at } },
  )

  if (held.modifiedCount !== 1)
    throw new BotStorageError(507, 'storage_quota_exceeded', 'There is no room left for this file')
}

/** Turns a file's hold into used bytes once its bytes are in, or lets the hold go. */
export async function settle(userId: string, file: StorageFile, stored: boolean, at: Date) {
  if (!file.reserved) {
    if (stored && counts(file.location)) await addUsage(userId, file.size, at)

    return
  }
  await storageUsage().updateOne(
    { _id: userId },
    {
      $inc: { reserved: -file.size, ...(stored ? { bytes: file.size } : {}) },
      $set: { updatedAt: at },
    },
  )
}

/** What a person uses of the operator's places, their limit and what is left. */
export async function userUsage(userId: string, limitBytes: number | null) {
  const usage = await storageUsage().findOne({ _id: userId })
  const bytes = Math.max(0, usage?.bytes ?? 0)

  return {
    bytes,
    limitBytes,
    freeBytes: limitBytes === null ? null : Math.max(0, limitBytes - bytes),
  }
}
