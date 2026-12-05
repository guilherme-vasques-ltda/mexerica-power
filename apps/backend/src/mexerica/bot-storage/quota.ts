import { randomUUID } from 'node:crypto'

import { withTransaction } from '@/lib/db'

import { BotStorageError } from './errors'
import { storageFiles, storageQuotas, storageSpaces, storageUsage } from './store'

import type { BotStorageProvider } from './provider'
import type { StorageFile, StorageLocation, StorageSpace } from './types'
import type { ClientSession, Filter } from 'mongodb'

/** Files in a person's own bucket are theirs to pay for; only the operator's places count. */
export const counts = (location: StorageLocation) => location.provider !== 's3'

export async function addUsage(userId: string, bytes: number, at: Date, session?: ClientSession) {
  await storageUsage().updateOne(
    { _id: userId },
    { $inc: { bytes }, $set: { updatedAt: at } },
    { upsert: true, session },
  )
}

/** A person's limit: their quota when one was set, else what the operator gives for free. */
export async function limitFor(userId: string, fallback: number | null): Promise<number | null> {
  const quota = await storageQuotas().findOne({ _id: userId })

  return quota ? quota.limitBytes : fallback
}

/** Holds room for a file; the check and the hold are one write, so two never share the room. */
async function reserve(
  userId: string,
  size: number,
  limit: number | null,
  at: Date,
  session: ClientSession,
) {
  await storageUsage().updateOne(
    { _id: userId },
    { $setOnInsert: { bytes: 0, reserved: 0, updatedAt: at } },
    { upsert: true, session },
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
    { session },
  )

  if (held.matchedCount !== 1)
    throw new BotStorageError(507, 'storage_quota_exceeded', 'There is no room left for this file')
}

/** Turns a file's hold into used bytes once its bytes are in, or lets the hold go. */
async function settle(
  userId: string,
  file: StorageFile,
  stored: boolean,
  at: Date,
  session: ClientSession,
) {
  if (!file.reserved) {
    if (stored && counts(file.location)) await addUsage(userId, file.size, at, session)

    return
  }
  await storageUsage().updateOne(
    { _id: userId },
    {
      $inc: { reserved: -file.size, ...(stored ? { bytes: file.size } : {}) },
      $set: { updatedAt: at },
    },
    { session },
  )
}

/** Records a pending file together with the room it holds, or neither. */
export async function insertPending(file: StorageFile, payer: string, limit: number | null) {
  await withTransaction(async (session) => {
    if (file.reserved) await reserve(payer, file.size, limit, file.createdAt, session)
    await storageFiles().insertOne(file, { session })
  })
}

/** Marks an upload ready and counts its bytes, in one go. */
export async function finishUpload(fileId: string, payer: string, sha256: string, at: Date) {
  let ready: StorageFile | null = null

  await withTransaction(async (session) => {
    ready = await storageFiles().findOneAndUpdate(
      { _id: fileId, state: 'uploading' },
      { $set: { state: 'ready', sha256, updatedAt: at } },
      { returnDocument: 'after', session },
    )
    if (ready) await settle(payer, ready, true, at, session)
  })

  return ready as StorageFile | null
}

/** Drops an upload that never finished and gives its room back, in one go. */
export async function discardUpload(file: StorageFile, filter: Filter<StorageFile>) {
  const space = await storageSpaces().findOne({ _id: file.spaceId })
  let gone = 0

  await withTransaction(async (session) => {
    gone = (await storageFiles().deleteOne({ ...filter, _id: file._id }, { session })).deletedCount
    if (gone && space) await settle(space.payerUserId, file, false, new Date(), session)
  })

  return gone > 0
}

/** Deletes a trashed file's record and takes its bytes off its payer's count, in one go. */
export async function removeTrashed(fileId: string, at: Date) {
  await withTransaction(async (session) => {
    const removed = await storageFiles().findOneAndDelete(
      { _id: fileId, trashedAt: { $exists: true } },
      { session },
    )

    if (removed?.state !== 'ready' || !counts(removed.location)) return
    const space = await storageSpaces().findOne({ _id: removed.spaceId }, { session })

    if (space) await addUsage(space.payerUserId, -removed.size, at, session)
  })
}

/**
 * The owner changed since the space was made (a group or team handed over): the space, the bytes
 * it holds in the operator's places and the room its uploads still hold move to the new one, in
 * one go, by whoever wins the swap.
 */
export async function movePayer(space: StorageSpace, payerUserId: string, at: Date) {
  let moved: StorageSpace | null = null

  await withTransaction(async (session) => {
    moved = await storageSpaces().findOneAndUpdate(
      { _id: space._id, payerUserId: space.payerUserId },
      { $set: { payerUserId, updatedAt: at } },
      { returnDocument: 'after', session },
    )
    if (!moved) return
    let bytes = 0
    let reserved = 0

    for (const file of await storageFiles()
      .find(
        { spaceId: space._id },
        { projection: { size: 1, state: 1, location: 1, reserved: 1 }, session },
      )
      .toArray()) {
      if (file.state === 'ready' && counts(file.location)) bytes += file.size
      else if (file.state !== 'ready' && file.reserved) reserved += file.size
    }
    if (bytes === 0 && reserved === 0) return
    for (const [userId, sign] of [
      [space.payerUserId, -1],
      [payerUserId, 1],
    ] as const)
      await storageUsage().updateOne(
        { _id: userId },
        { $inc: { bytes: sign * bytes, reserved: sign * reserved }, $set: { updatedAt: at } },
        { upsert: true, session },
      )
  })

  return moved ?? (await storageSpaces().findOne({ _id: space._id })) ?? space
}

/** What a person uses of the operator's places, their limit and what is still free to hold. */
export async function userUsage(userId: string, limitBytes: number | null) {
  const usage = await storageUsage().findOne({ _id: userId })
  const bytes = Math.max(0, usage?.bytes ?? 0)
  const held = Math.max(0, usage?.reserved ?? 0)

  return {
    bytes,
    limitBytes,
    freeBytes: limitBytes === null ? null : Math.max(0, limitBytes - bytes - held),
  }
}

/**
 * Bytes that landed after the clean-up dropped their upload: they go now, or a record the clean-up
 * picks up on its next pass keeps them from being left behind.
 */
export async function dropLateBytes(provider: BotStorageProvider, file: StorageFile) {
  try {
    await provider.remove(file.objectKey)
  } catch {
    const { reserved: _held, ...rest } = file

    await storageFiles().insertOne({
      ...rest,
      _id: randomUUID(),
      origin: { kind: 'upload' },
      state: 'discarding',
      updatedAt: new Date(0),
    })
  }
}
