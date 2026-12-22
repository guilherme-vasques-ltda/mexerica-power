import { randomUUID } from 'node:crypto'

import { withTransaction } from '@/lib/db'

import { BotStorageError } from './errors'
import { dropPayerItems } from './move-items'
import { LocalDiskProvider } from './providers/local'
import { storageFiles, storageQuotas, storageSpaces, storageUsage } from './store'

import type { BotStorageProvider } from './provider'
import type { RemovedHook, StorageFile, StorageLocation, StorageSpace } from './types'
import type { ClientSession, Filter } from 'mongodb'

/** Files in a person's own bucket or on their computer are theirs; only the operator's count. */
export const counts = (location: StorageLocation) => !['s3', 'device'].includes(location.provider)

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

/** Adds `size` to `field` when it fits; the check and the add are one write, so two never share. */
export async function addWithin(
  userId: string,
  field: 'bytes' | 'reserved',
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
    { $inc: { [field]: size }, $set: { updatedAt: at } },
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

/**
 * Who pays for a space right now, read inside the caller's transaction. The space's revision is
 * bumped too, so a payer change running at the same time waits for the caller or sees what it did.
 */
async function payerOf(spaceId: string, session: ClientSession) {
  const space = await storageSpaces().findOneAndUpdate(
    { _id: spaceId },
    { $inc: { revision: 1 } },
    { returnDocument: 'after', session },
  )

  return space?.payerUserId ?? null
}

/**
 * Records a pending file together with the room it holds, or neither. Its place, and whether it
 * holds room, follow the payer read in this same transaction, so a payer change cannot split them.
 */
export async function insertPending(
  file: StorageFile,
  space: StorageSpace,
  ctx: {
    place?: (space: StorageSpace, session?: ClientSession) => Promise<StorageLocation>
    limit?: (userId: string) => Promise<number | null>
  },
) {
  await withTransaction(async (session) => {
    const payerUserId = await payerOf(file.spaceId, session)

    if (!payerUserId) throw new BotStorageError(404, 'not_found', 'Space not found')
    file.location = ctx.place ? await ctx.place({ ...space, payerUserId }, session) : space.location
    delete file.reserved
    if (ctx.limit && counts(file.location)) {
      file.reserved = true
      const limit = await ctx.limit(payerUserId)

      await addWithin(payerUserId, 'reserved', file.size, limit, file.createdAt, session)
    }
    await storageFiles().insertOne(file, { session })
  })
}

/** Marks an upload ready and counts its bytes for whoever pays for its space now, in one go. */
export async function finishUpload(fileId: string, sha256: string, at: Date) {
  let ready: StorageFile | null = null

  await withTransaction(async (session) => {
    ready = await storageFiles().findOneAndUpdate(
      { _id: fileId, state: 'uploading' },
      { $set: { state: 'ready', sha256, updatedAt: at } },
      { returnDocument: 'after', session },
    )
    const payer = ready && (await payerOf(ready.spaceId, session))

    if (ready && payer) await settle(payer, ready, true, at, session)
  })

  return ready as StorageFile | null
}

/**
 * Settles an upload whose writer failed. Before any byte went out it can be tried again; after,
 * the clean-up removes what may have landed, and once the bytes were seen stored, nothing more of
 * the writer can land, so the record waits only for that removal.
 */
export async function failUpload(fileId: string, at: Date, step: 'before' | 'sent' | 'stored') {
  const mine = { $eq: ['$state', 'uploading'] }

  // One write: the clean-up may have taken it first, and what it removes from then on is known
  // either way; once back to pending it is another attempt's, which this never touches.
  await storageFiles().updateOne(
    { _id: fileId, state: step === 'sent' ? 'uploading' : { $in: ['uploading', 'discarding'] } },
    [
      {
        $set: {
          state: { $cond: [mine, step === 'before' ? 'pending' : 'discarding', '$state'] },
          updatedAt: { $cond: [mine, at, '$updatedAt'] },
          // Only bytes that went out without being seen stored leave their outcome open.
          ...(step !== 'sent' && { sending: '$$REMOVE' }),
        },
      },
    ],
  )
}

/** Drops an upload that never finished and gives its room back, in one go. */
export async function discardUpload(file: StorageFile, filter: Filter<StorageFile>) {
  let gone = 0

  await withTransaction(async (session) => {
    const at = new Date()

    gone = (await storageFiles().deleteOne({ ...filter, _id: file._id }, { session })).deletedCount
    const payer = gone ? await payerOf(file.spaceId, session) : null

    if (payer) await settle(payer, file, false, at, session)
  })

  return gone > 0
}

/**
 * Deletes a trashed file's record and, in one go, gives its payer back the bytes or room it held.
 */
export async function removeTrashed(fileId: string, at: Date, onRemoved?: RemovedHook) {
  await withTransaction(async (session) => {
    const removed = await storageFiles().findOneAndDelete(
      {
        _id: fileId,
        trashedAt: { $exists: true },
        state: { $in: ['pending', 'ready', 'unavailable'] },
      },
      { session },
    )

    if (!removed) return
    await onRemoved?.(removed, session)
    const ready = removed.state === 'ready'

    if (ready ? !counts(removed.location) : !removed.reserved) return
    const payer = await payerOf(removed.spaceId, session)

    if (!payer) return
    if (ready) await addUsage(payer, -removed.size, at, session)
    else await settle(payer, removed, false, at, session)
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
      { $set: { payerUserId, updatedAt: at }, $inc: { revision: 1 } },
      { returnDocument: 'after', session },
    )
    if (!moved) return
    await dropPayerItems(space._id, space.payerUserId, at, session)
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
    // On the server's own disk the clean-up may have fenced the file already, and that is gone.
    await (provider instanceof LocalDiskProvider
      ? provider.removeFenced(file.objectKey)
      : provider.remove(file.objectKey))
  } catch {
    const { reserved: _held, sending: _sent, ...rest } = file

    await storageFiles().insertOne({
      ...rest,
      _id: randomUUID(),
      origin: { kind: 'upload' },
      state: 'discarding',
      updatedAt: new Date(0),
    })
  }
  // Its writer saw the bytes land, so nothing of it can land later: what is left is known.
  await storageFiles().updateOne(
    { _id: file._id, state: 'discarding' },
    { $unset: { sending: '' } },
  )
}
