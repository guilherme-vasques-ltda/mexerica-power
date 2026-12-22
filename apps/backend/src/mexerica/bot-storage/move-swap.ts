// The one write that hands a file to its copy (MEP-180 S6), or changes nothing.
import { withTransaction } from '@/lib/db'

import { forgetFileText } from '../search/forget-texts'

import { BotStorageError } from './files'
import { MoveStop, ours } from './move-beat'
import { refusedDestination } from './move-guard'
import { addUsage, addWithin, counts } from './quota'
import { storageConnections, storageFiles, storageMoveItems, storageSpaces } from './store'

import type { BotStorageContext } from './files'
import type { StorageFile, StorageLocation, StorageMoveItem } from './types'
import type { ClientSession } from 'mongodb'

/**
 * A ready file changing place, inside the caller's transaction: its bytes leave the payer's count
 * when it goes to their own bucket and join it, within their limit, when it comes back. The old
 * copy left behind is never counted, so a move charges once.
 */
async function chargeMove(
  userId: string,
  size: number,
  from: StorageLocation,
  to: StorageLocation,
  limit: number | null,
  at: Date,
  session: ClientSession,
) {
  if (counts(from) === counts(to)) return
  if (counts(to)) await addWithin(userId, 'bytes', size, limit, at, session)
  else await addUsage(userId, -size, at, session)
}

/** Points the file at its copy and notes the old one, in one go, or changes nothing. */
export async function swap(
  ctx: BotStorageContext,
  item: StorageMoveItem,
  file: StorageFile,
  at: Date,
) {
  const limit = (await ctx.limit?.(item.payerUserId)) ?? null

  await withTransaction(async (session) => {
    const mine = await storageMoveItems().updateOne(
      ours(item),
      { $set: { state: 'moved', updatedAt: at }, $unset: { beatAt: '' } },
      { session },
    )

    if (mine.matchedCount !== 1) throw new MoveStop('lost')
    // The space's revision and the connection's are written, not only read, so a payer change or
    // a disconnect running at the same time waits for this, or wins first and stops it.
    const space = await storageSpaces().findOneAndUpdate(
      { _id: file.spaceId, payerUserId: item.payerUserId },
      { $inc: { revision: 1 } },
      { session },
    )

    if (!space) throw new MoveStop('payer_changed')
    const refused = await refusedDestination(item, file.spaceId, session)

    if (refused) throw new MoveStop(refused)
    if (item.to.provider === 's3') {
      const open = await storageConnections().findOneAndUpdate(
        { _id: item.to.connectionId, userId: item.payerUserId, state: 'ok' },
        { $inc: { revision: 1 } },
        { session },
      )

      if (!open) throw new MoveStop('destination_changed')
    }
    // Only the exact copy that was read, still whole and not on its way out of the trash; a
    // rename or a trip to the trash touches other fields and both stand.
    const swapped = await storageFiles().findOneAndUpdate(
      {
        _id: file._id,
        objectKey: item.fromKey,
        state: 'ready',
        purgingAt: { $exists: false },
      },
      { $set: { location: item.to, objectKey: item.toKey! } },
      { session },
    )

    if (!swapped) throw new MoveStop('file_changed')
    try {
      await chargeMove(
        item.payerUserId,
        swapped.size,
        swapped.location,
        item.to,
        limit,
        at,
        session,
      )
    } catch (error) {
      if (error instanceof BotStorageError) throw new MoveStop(error.code)
      throw error
    }
  })
  // A file kept on the person's own computer leaves no text on the server.
  if (item.to.provider === 'device' && file.origin.kind === 'transfer')
    await forgetFileText(file.origin.transferItemId)
}
