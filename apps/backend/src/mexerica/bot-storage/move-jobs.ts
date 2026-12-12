// The rows of a move (MEP-180 S6): which files join it and how it ends once nothing is left.
import { BotStorageError } from './files'
import { atPlace } from './move-items'
import { storageFiles, storageMoveItems, storageMoves, storageSpaces } from './store'

import type { StorageMove, StorageMoveItem } from './types'
import type { Filter } from 'mongodb'

export type Owner = { teamId: string; userId: string }

const KEPT_MS = 30 * 86_400_000

/** Rows that hold nothing more, which go once their move is done. */
export const SETTLED = ['queued', 'failed', 'skipped', 'removed'] as const
/** Rows a copying move still works on. */
export const OPEN: Filter<StorageMoveItem> = {
  $or: [{ state: { $in: ['queued', 'copying'] } }, { state: 'failed', retryAt: { $exists: true } }],
}

export const notFound = () => new BotStorageError(404, 'not_found', 'Move not found')

/** The files of the payer's spaces in the team that are not at the move's place yet. */
export async function pending(move: StorageMove, states: string[]) {
  const spaces = await storageSpaces()
    .find(
      {
        teamId: move.teamId,
        payerUserId: move.payerUserId,
        ...(move.documents === true ? {} : { kind: { $ne: 'document' as const } }),
      },
      { projection: { _id: 1 } },
    )
    .toArray()

  return {
    spaceId: { $in: spaces.map((space) => space._id) },
    state: { $in: states as never[] },
    $nor: [atPlace(move.to)],
  }
}

/** Adds a row for every file of the payer still elsewhere; returns how many were new. */
export async function itemize(move: StorageMove, at: Date) {
  const cursor = storageFiles().find(
    { ...(await pending(move, ['ready'])), purgingAt: { $exists: false } },
    { projection: { _id: 1, size: 1 } },
  )
  let added = 0
  let batch: { _id: string; size: number }[] = []
  const flush = async () => {
    if (!batch.length) return
    const written = await storageMoveItems().bulkWrite(
      batch.map((file) => ({
        updateOne: {
          filter: { _id: `${move._id}:${file._id}` },
          update: {
            $setOnInsert: {
              moveId: move._id,
              teamId: move.teamId,
              payerUserId: move.payerUserId,
              fileId: file._id,
              size: file.size,
              to: move.to,
              state: 'queued' as const,
              attempt: 0,
              updatedAt: at,
            },
          },
          upsert: true,
        },
      })),
      { ordered: false },
    )

    added += written.upsertedCount
    batch = []
  }

  for await (const file of cursor) {
    batch.push(file)
    if (batch.length >= 500) await flush()
  }
  await flush()

  return added
}

/** Ends a move with nothing left to do: what it did is kept on it, its empty rows go. */
export async function close(move: StorageMove, at: Date) {
  if (await storageMoveItems().countDocuments({ moveId: move._id, state: 'moved' }, { limit: 1 }))
    return
  const summary = await tally(move._id)
  const failures = (
    await storageMoveItems()
      .find({ moveId: move._id, state: 'failed' }, { projection: { fileId: 1, reason: 1 } })
      .limit(50)
      .toArray()
  ).map((item) => ({ fileId: item.fileId, reason: item.reason ?? 'copy_failed' }))
  const done = await storageMoves().updateOne(
    { _id: move._id, state: move.state },
    {
      $set: {
        state: 'done',
        summary,
        failures,
        updatedAt: at,
        expiresAt: new Date(at.getTime() + KEPT_MS),
      },
      $unset: { active: '' },
    },
  )

  if (done.modifiedCount)
    await storageMoveItems().deleteMany({
      moveId: move._id,
      state: { $in: [...SETTLED] },
      'leftovers.0': { $exists: false },
    })
}

export async function tally(moveId: string) {
  const rows = await storageMoveItems()
    .aggregate<{ _id: string; files: number; bytes: number }>([
      { $match: { moveId } },
      { $group: { _id: '$state', files: { $sum: 1 }, bytes: { $sum: '$size' } } },
    ])
    .toArray()

  return Object.fromEntries(rows.map((row) => [row._id, { files: row.files, bytes: row.bytes }]))
}
