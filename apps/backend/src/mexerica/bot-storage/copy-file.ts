import { BotStorageError } from './errors'
import { createPendingFile, now, providerFor, receiveFile } from './files'
import { storageFiles } from './store'
import { deleteForever } from './trash'

import type { BotStorageContext } from './files'
import type { StorageFile, StorageFileOrigin, StorageSpace } from './types'

const gone = (): never => {
  throw new BotStorageError(409, 'storage_file_unavailable', 'This file is not available')
}

/**
 * A second file with the same bytes, in the same space: an upload like any other, so it takes a
 * free name, the payer's place and room. A copy that does not match its original never stays.
 */
export async function copyFile(
  ctx: BotStorageContext,
  space: StorageSpace,
  file: StorageFile,
  folder: string,
  userId: string,
  origin: StorageFileOrigin = { kind: 'upload' },
): Promise<StorageFile> {
  if (file.trashedAt) throw new BotStorageError(409, 'storage_in_trash', 'Restore the file first')
  if (file.state !== 'ready') return gone()
  const stored = await (await providerFor(ctx, file.location)).read(file.objectKey)

  if (!stored) return gone()
  let copy: StorageFile

  try {
    if (stored.size !== file.size) return gone()
    const pending = await createPendingFile(ctx, space, {
      folder,
      name: file.name,
      size: file.size,
      contentType: file.contentType,
      origin,
      createdBy: { userId },
    })

    copy = await receiveFile(ctx, pending._id, stored.body)
  } catch (error) {
    await stored.body.cancel().catch(() => undefined)
    throw error
  }
  if (!file.sha256 || copy.sha256 === file.sha256) return copy
  const at = now(ctx)
  const dropped = await storageFiles().findOneAndUpdate(
    { _id: copy._id },
    { $set: { trashedAt: at, purgeAfter: at } },
    { returnDocument: 'after' },
  )

  if (dropped) await deleteForever(ctx, dropped).catch(() => undefined)

  return gone()
}
