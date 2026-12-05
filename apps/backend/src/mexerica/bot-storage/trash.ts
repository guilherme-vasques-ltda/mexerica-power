import { BotStorageError, addUsage, freeName, now, providerFor } from './files'
import { storageFiles, storageSpaces } from './store'

import type { BotStorageContext } from './files'
import type { StorageFile } from './types'

export async function trashFile(ctx: BotStorageContext, file: StorageFile) {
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

  return trashed ?? file
}

export async function restoreFile(ctx: BotStorageContext, file: StorageFile) {
  if (!file.trashedAt) return file
  const name = await freeName(file.spaceId, file.folder, file.name)
  const restored = await storageFiles().findOneAndUpdate(
    { _id: file._id, trashedAt: { $exists: true } },
    { $set: { name, updatedAt: now(ctx) }, $unset: { trashedAt: '', purgeAfter: '' } },
    { returnDocument: 'after' },
  )

  return restored ?? file
}

/** Deletes a file in the trash for good: the bytes first, then the record and its usage. */
export async function deleteForever(ctx: BotStorageContext, file: StorageFile) {
  if (!file.trashedAt)
    throw new BotStorageError(409, 'storage_not_in_trash', 'Move the file to the trash first')
  await (await providerFor(ctx, file.location)).remove(file.objectKey)
  const removed = await storageFiles().findOneAndDelete({
    _id: file._id,
    trashedAt: { $exists: true },
  })

  if (removed?.state !== 'ready') return
  const space = await storageSpaces().findOne({ _id: removed.spaceId })

  if (space) await addUsage(space.payerUserId, -removed.size, now(ctx))
}

/** Deletes every trashed file whose time is up; returns how many went. */
export async function purgeExpiredTrash(ctx: BotStorageContext, limit = 200): Promise<number> {
  const due = await storageFiles()
    .find({ purgeAfter: { $lte: now(ctx) }, trashedAt: { $exists: true } })
    .limit(limit)
    .toArray()

  for (const file of due) await deleteForever(ctx, file)

  return due.length
}
