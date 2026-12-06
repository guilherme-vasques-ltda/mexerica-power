// The move's part of the sweeper's loop (MEP-180 S6), bounded per pass.
import { logEvent } from '@/lib/observability'

import { providerFor } from './files'
import { MOVE_STALE_MS } from './move-beat'
import { ATTEMPTS, dropLeftovers, leftoverAfter, removeUnused, copyItem } from './move-copy'
import { OPEN, close, itemize, pending } from './move-jobs'
import { cancelMove } from './moves'
import { storageConnections, storageFiles, storageMoveItems, storageMoves } from './store'

import type { BotStorageContext } from './files'
import type { StorageMove, StorageMoveItem } from './types'

/** A copy whose process went quiet is taken up again; what it may have written is noted. */
async function takeOverStale(at: Date) {
  const stale = await storageMoveItems()
    .find({ state: 'copying', beatAt: { $lt: new Date(at.getTime() - MOVE_STALE_MS) } })
    .limit(200)
    .toArray()

  for (const item of stale)
    await storageMoveItems().updateOne(
      { _id: item._id, state: 'copying', attempt: item.attempt, beatAt: item.beatAt },
      {
        $set: {
          state: item.attempt < ATTEMPTS ? 'queued' : 'failed',
          reason: 'interrupted',
          updatedAt: at,
        },
        $push: { leftovers: { key: item.toKey!, after: leftoverAfter(item.startedAt!) } },
      },
    )
}

/**
 * Removes old copies: those of a move the person said yes to, and those whose file is gone, since
 * deleting the file for good was itself the person's yes for its bytes.
 */
async function removeOldCopies(ctx: BotStorageContext, at: Date, limit: number) {
  const cleaning = (
    await storageMoves()
      .find({ state: 'cleaning' }, { projection: { _id: 1 } })
      .toArray()
  ).map((move) => move._id)
  const confirmed = await storageMoveItems()
    .find({ moveId: { $in: cleaning }, state: 'moved' })
    .sort({ updatedAt: 1 })
    .limit(limit)
    .toArray()
  const orphaned = await storageMoveItems()
    .aggregate<StorageMoveItem>([
      { $match: { state: 'moved' } },
      { $sort: { updatedAt: 1 } },
      {
        $lookup: {
          from: 'mexerica_storage_files',
          localField: 'fileId',
          foreignField: '_id',
          pipeline: [{ $project: { _id: 1 } }],
          as: 'file',
        },
      },
      { $match: { file: { $size: 0 } } },
      { $project: { file: 0 } },
      { $limit: limit },
    ])
    .toArray()
  let removed = 0

  // One that cannot go yet moves to the back, so it never holds the others up.
  const later = (item: StorageMoveItem) =>
    storageMoveItems().updateOne({ _id: item._id, state: 'moved' }, { $set: { updatedAt: at } })

  for (const item of [...confirmed, ...orphaned]) {
    try {
      if (!(await removeUnused(await providerFor(ctx, item.from!), item.fromKey!))) {
        logEvent('warn', 'mexerica.bot_storage.move_old_copy_in_use', {})
        await later(item)
        continue
      }
      removed += (
        await storageMoveItems().updateOne(
          { _id: item._id, state: 'moved' },
          { $set: { state: 'removed', updatedAt: at } },
        )
      ).modifiedCount
    } catch {
      await later(item).catch(() => undefined)
    }
  }
  for (const move of await storageMoves()
    .find({ state: { $in: ['copied', 'cancelled', 'cleaning'] } })
    .toArray())
    await close(move, at)

  return removed
}

/** Ends the copying of a move once every file was tried and none is on its way in elsewhere. */
async function finishCopying(move: StorageMove, at: Date) {
  const working = { moveId: move._id, state: { $in: ['queued' as const, 'copying' as const] } }

  if (await storageMoveItems().countDocuments(working, { limit: 1 })) return
  // A move cancelled or erased since it was read takes no new rows.
  if (!(await storageMoves().countDocuments({ _id: move._id, state: 'copying' }, { limit: 1 })))
    return
  // A file that turned ready since joins now, while another waits to be tried again.
  if (await itemize(move, at)) return
  if (await storageMoveItems().countDocuments({ moveId: move._id, ...OPEN }, { limit: 1 })) return
  // An upload placed before the person changed place lands at the old one: it is waited for.
  if (
    await storageFiles().countDocuments(await pending(move, ['pending', 'uploading']), { limit: 1 })
  )
    return
  const copied = await storageMoves().findOneAndUpdate(
    { _id: move._id, state: 'copying' },
    { $set: { state: 'copied', updatedAt: at }, $unset: { active: '' } },
    { returnDocument: 'after' },
  )

  if (copied) await close(copied, at)
}

/** Whether the move's place still takes the person's files. */
async function placeOpen(move: StorageMove) {
  if (move.to.provider !== 's3') return true

  return Boolean(
    await storageConnections().findOne(
      { _id: move.to.connectionId, state: 'ok' },
      { projection: { _id: 1 } },
    ),
  )
}

/**
 * One pass, in the sweeper's loop: copies at most `limit` files across the copying moves, then
 * takes up stopped copies, leftovers and old copies. Copying runs only while `copy` is on; the
 * clean-up always does, so nothing a move wrote is ever left behind.
 */
export async function sweepMoves(
  ctx: BotStorageContext,
  options: { copy: boolean; limit?: number },
) {
  const clock = ctx.now ?? (() => new Date())
  const at = clock()
  const limit = options.limit ?? 20
  let copied = 0
  let tried = 0

  await takeOverStale(at)
  if (options.copy)
    for (const move of await storageMoves().find({ state: 'copying' }).toArray()) {
      if (!(await placeOpen(move))) {
        await cancelMove(
          { teamId: move.teamId, userId: move.payerUserId },
          move._id,
          at,
          'destination_changed',
        ).catch(() => undefined)
        continue
      }
      const due = await storageMoveItems()
        .find({
          moveId: move._id,
          $or: [{ state: 'queued' }, { state: 'failed', retryAt: { $lte: at } }],
        })
        .limit(Math.max(0, limit - tried))
        .toArray()

      for (const item of due) {
        tried++
        if (await copyItem(ctx, item, clock)) copied++
      }
      await finishCopying(move, clock())
      if (tried >= limit) break
    }
  const leftovers = await dropLeftovers(ctx, clock())
  const removed = await removeOldCopies(ctx, clock(), 200)

  return { copied, tried, leftovers, removed }
}
