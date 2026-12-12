// Moving a person's files to where their new files go now (MEP-180 S6): their own bucket after
// they connect one or change it, or back to the server's places after they disconnect it. Every
// file is copied and checked before its record changes; the old copies stay until the person says
// yes, and every row that names bytes stays in sight of the clean-up and of erasure.
import { randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { placeFile } from './connections'
import { BotStorageError } from './files'
import { leftoverAfter } from './move-copy'
import { OPEN, close, itemize, notFound, tally } from './move-jobs'

import type { Owner } from './move-jobs'
import {
  ensureBotStorageIndexes,
  storageConnections,
  storageFiles,
  storageMoveItems,
  storageMoves,
  storageSpaces,
} from './store'

import type { BotStorageContext } from './files'
import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'
import type { StorageLocation, StorageMove, StorageMoveItem, StorageSpace } from './types'
import type { Filter } from 'mongodb'

/**
 * Starts moving the person's files in the team to where their new files go now. One copying move
 * per person and team: a second start answers 409 until it ends.
 */
export async function startMove(
  settings: MexericaBotStorageSettings,
  owner: Owner,
  at = new Date(),
): Promise<StorageMove> {
  await ensureBotStorageIndexes()
  const to = await placeFile(settings, {
    teamId: owner.teamId,
    payerUserId: owner.userId,
    location: { provider: 'local' },
  } as StorageSpace)
  const move: StorageMove = {
    _id: randomUUID(),
    teamId: owner.teamId,
    payerUserId: owner.userId,
    to,
    documents: takesDocuments(settings, to),
    state: 'copying',
    active: true,
    createdAt: at,
    updatedAt: at,
  }

  try {
    await storageMoves().insertOne(move)
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000)
      throw new BotStorageError(409, 'storage_move_running', 'A move is already running')
    throw error
  }
  await itemize(move, at)

  return move
}

// A document goes only where placeDocument may put it (MEP-427): never the operator's bucket or
// this server's disk unless the operator says so, never a computer outside the Drive's choice.
function takesDocuments(settings: MexericaBotStorageSettings, to: StorageLocation) {
  if (to.provider === 's3') return true
  if (to.provider === 'managed') return settings.driveManaged === true
  if (to.provider === 'local') return settings.driveServerDisk === true

  return false
}

async function ownMove(owner: Owner, moveId: string) {
  const move = await storageMoves().findOne({
    _id: moveId,
    teamId: owner.teamId,
    payerUserId: owner.userId,
  })

  if (!move) throw notFound()

  return move
}

/**
 * Stops copying. Files already moved stay moved, and their old copies stay until the person says
 * yes; a copy on its way is let go and its bytes noted, to be removed.
 */
export async function cancelMove(
  owner: Owner,
  moveId: string,
  at = new Date(),
  reason?: StorageMove['reason'],
) {
  const move = await ownMove(owner, moveId)
  const cancelled = await storageMoves().findOneAndUpdate(
    { _id: move._id, state: 'copying' },
    {
      $set: { state: 'cancelled', updatedAt: at, ...(reason ? { reason } : {}) },
      $unset: { active: '' },
    },
    { returnDocument: 'after' },
  )

  if (!cancelled)
    throw new BotStorageError(409, 'storage_move_not_running', 'This move is not copying')
  await storageMoveItems().updateMany(
    { moveId, ...OPEN, state: { $ne: 'copying' } },
    { $set: { state: 'skipped', reason: 'cancelled', updatedAt: at }, $unset: { retryAt: '' } },
  )
  for (const item of await storageMoveItems().find({ moveId, state: 'copying' }).toArray())
    await storageMoveItems().updateOne(
      { _id: item._id, state: 'copying', attempt: item.attempt },
      {
        $set: { state: 'skipped', reason: 'cancelled', updatedAt: at },
        $push: { leftovers: { key: item.toKey!, after: leftoverAfter(item.startedAt!) } },
      },
    )
  await close(cancelled, at)

  return (await storageMoves().findOne({ _id: moveId })) ?? cancelled
}

/** The person's yes: the old copies of the files this move moved go now. */
export async function confirmMove(owner: Owner, moveId: string, at = new Date()) {
  const move = await ownMove(owner, moveId)
  const confirmed = await storageMoves().findOneAndUpdate(
    { _id: move._id, state: { $in: ['copied', 'cancelled'] } },
    { $set: { state: 'cleaning', confirmedAt: at, updatedAt: at } },
    { returnDocument: 'after' },
  )

  if (confirmed) return confirmed
  if (move.state === 'cleaning' || move.state === 'done') return move
  throw new BotStorageError(409, 'storage_move_not_ready', 'This move is still copying')
}

const publicPlace = (location: StorageLocation) =>
  location.provider === 's3'
    ? { provider: 's3', connectionId: location.connectionId, bucket: location.bucket }
    : { provider: location.provider }

/** What an app sees of a move: counts, the old copies still kept and why files did not move. */
export async function publicMove(move: StorageMove) {
  const done = move.state === 'done'
  const counts = done && move.summary ? move.summary : await tally(move._id)
  const failed: Pick<StorageMoveItem, 'fileId' | 'reason' | 'retryAt'>[] =
    done && move.failures
      ? move.failures
      : await storageMoveItems()
          .find(
            { moveId: move._id, state: 'failed' },
            { projection: { fileId: 1, reason: 1, retryAt: 1 } },
          )
          .limit(50)
          .toArray()
  const names = new Map(
    (
      await storageFiles()
        .find({ _id: { $in: failed.map((item) => item.fileId) } }, { projection: { name: 1 } })
        .toArray()
    ).map((file) => [file._id, file.name]),
  )

  return {
    id: move._id,
    state: move.state,
    ...(move.reason ? { reason: move.reason } : {}),
    to: publicPlace(move.to),
    files: counts,
    oldCopies: counts.moved?.files ?? 0,
    failures: failed.map((item) => ({
      fileId: item.fileId,
      name: names.get(item.fileId) ?? null,
      reason: item.reason ?? 'copy_failed',
      retrying: Boolean(item.retryAt),
    })),
    createdAt: move.createdAt.toISOString(),
    updatedAt: move.updatedAt.toISOString(),
    ...(move.confirmedAt ? { confirmedAt: move.confirmedAt.toISOString() } : {}),
  }
}

export async function listMoves(owner: Owner) {
  await ensureBotStorageIndexes()
  const moves = await storageMoves()
    .find({ teamId: owner.teamId, payerUserId: owner.userId })
    .sort({ createdAt: -1 })
    .limit(20)
    .toArray()

  return Promise.all(moves.map(publicMove))
}

export async function moveProgress(owner: Owner, moveId: string) {
  return publicMove(await ownMove(owner, moveId))
}
