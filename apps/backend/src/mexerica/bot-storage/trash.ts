import { dropItemLinks } from '../drive/public-link-store'
import { forgetFileText } from '../search/forget-texts'

import { BotStorageError, freeName, now, providerFor } from './files'
import { removeTrashed } from './quota'
import { storageFiles, storageSpaces } from './store'

import type { BotStorageContext } from './files'
import type { RemovedHook, StorageFile } from './types'

/** A file on a computer it may not be reached on is neither trashed nor deleted: it stays as is. */
async function reachable(ctx: BotStorageContext, file: StorageFile) {
  if (file.location.provider === 'device')
    await (await providerFor(ctx, file.location)).reachable?.()
}

export async function trashFile(ctx: BotStorageContext, file: StorageFile) {
  if (!file.trashedAt) await reachable(ctx, file)
  // Its text leaves the search at once; a restored file is not read again.
  if (file.origin.kind === 'transfer') await forgetFileText(file.origin.transferItemId)
  const at = now(ctx)
  const trashed = await storageFiles().findOneAndUpdate(
    { _id: file._id, trashedAt: { $exists: false } },
    {
      $set: {
        trashedAt: at,
        purgeAfter: new Date(at.getTime() + ctx.trashDays * 86_400_000),
        updatedAt: at,
      },
    },
    { returnDocument: 'after' },
  )

  // For good: restoring the file does not bring its public link back.
  await dropItemLinks('file', [file._id])

  return trashed ?? file
}

export async function holdUnverifiedFile(ctx: BotStorageContext, file: StorageFile) {
  const at = now(ctx)

  await storageFiles().updateOne({ _id: file._id, spaceId: file.spaceId }, [
    {
      $set: {
        safetyHeld: true,
        state: { $cond: [{ $eq: ['$state', 'ready'] }, 'unavailable', '$state'] },
        trashedAt: { $ifNull: ['$trashedAt', at] },
        updatedAt: at,
      },
    },
    { $unset: 'purgeAfter' },
  ])
}

const held = (): never => {
  throw new BotStorageError(409, 'storage_file_unavailable', 'This file is not available')
}

export async function restoreFile(ctx: BotStorageContext, file: StorageFile) {
  if (file.safetyHeld) return held()
  if (!file.trashedAt) return file
  await dropItemLinks('file', [file._id])
  const name = await freeName(file.spaceId, file.folder, file.name)
  const restored = await storageFiles().findOneAndUpdate(
    {
      _id: file._id,
      trashedAt: { $exists: true },
      purgingAt: { $exists: false },
      safetyHeld: { $exists: false },
      // An upload whose bytes the clean-up is taking stays in the trash until it is gone.
      state: { $ne: 'discarding' },
    },
    { $set: { name, updatedAt: now(ctx) }, $unset: { trashedAt: '', purgeAfter: '' } },
    { returnDocument: 'after' },
  )

  if (restored) return restored
  // Someone else got there first: answer with what the file is now.
  const current = await storageFiles().findOne({ _id: file._id })

  if (!current) throw new BotStorageError(404, 'not_found', 'File not found')
  if (current.safetyHeld) return held()
  if (current.purgingAt || current.state === 'discarding')
    throw new BotStorageError(409, 'storage_being_deleted', 'This file is already being deleted')

  return current
}

/** A deletion that stopped half way is taken up again after this long. */
const PURGE_RETRY_MS = 10 * 60_000

/**
 * Deletes a file in the trash for good. The record is claimed first, so a restore that races it
 * either wins (and nothing is deleted) or is refused; then the bytes go, then the record.
 */
export async function deleteForever(
  ctx: BotStorageContext,
  file: StorageFile,
  /** Runs in the transaction that removes the record, so it happens once per file or not at all. */
  onRemoved?: RemovedHook,
) {
  if (!file.trashedAt)
    throw new BotStorageError(409, 'storage_not_in_trash', 'Move the file to the trash first')
  await reachable(ctx, file)
  const at = now(ctx)
  const claimed = await storageFiles().findOneAndUpdate(
    {
      _id: file._id,
      trashedAt: { $exists: true },
      // Bytes on their way in would land after the record went; the upload settles first.
      state: { $in: ['pending', 'ready', 'unavailable'] },
      $or: [
        { purgingAt: { $exists: false } },
        { purgingAt: { $lte: new Date(at.getTime() - PURGE_RETRY_MS) } },
      ],
    },
    { $set: { purgingAt: at } },
  )

  if (!claimed) {
    if (await storageFiles().countDocuments({ _id: file._id }, { limit: 1 }))
      throw new BotStorageError(409, 'storage_being_deleted', 'This file is already being deleted')

    return
  }
  try {
    // The claimed record, not the one read before: a move may have changed where the bytes are.
    await (await providerFor(ctx, claimed.location)).remove(claimed.objectKey)
  } catch (error) {
    await storageFiles().updateOne({ _id: file._id, purgingAt: at }, { $unset: { purgingAt: '' } })
    throw error
  }
  await removeTrashed(file._id, now(ctx), onRemoved)
}

/**
 * Deletes every trashed file whose time is up; returns how many went. This is the trash working as
 * the person was told it would: whoever moved a file there, the person sees it and can restore it
 * until then. Only deleting at once, before that time, waits for the person's own yes.
 */
export async function purgeExpiredTrash(ctx: BotStorageContext, limit = 200): Promise<number> {
  const due = await storageFiles()
    .find({
      purgeAfter: { $lte: now(ctx) },
      trashedAt: { $exists: true },
      // Only what deleteForever may take, so uploads still settling never fill the batch.
      state: { $in: ['pending', 'ready', 'unavailable'] },
    })
    .limit(limit)
    .toArray()

  for (const file of due) await deleteForever(ctx, file).catch(() => undefined)

  return due.length
}
