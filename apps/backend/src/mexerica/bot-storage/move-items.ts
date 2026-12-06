// What the rows of a move (MEP-180 S6) say about bytes, for whoever must not lose sight of them.
import { storageFiles, storageMoveItems } from './store'

import type { StorageFile, StorageLocation, StorageMoveItem } from './types'
import type { ClientSession, Filter } from 'mongodb'

/** Rows that still name bytes somewhere: a copy being written, an old copy, or a leftover. */
export const HOLDS_BYTES: Filter<StorageMoveItem> = {
  $or: [{ state: { $in: ['copying', 'moved'] } }, { 'leftovers.0': { $exists: true } }],
}

/** Rows that still need a connection: the old copies kept in it and what is written to it. */
export const bytesIn = (connections: string | string[]): Filter<StorageMoveItem> => {
  const connectionId = typeof connections === 'string' ? connections : { $in: connections }

  return {
    $or: [
      { 'from.connectionId': connectionId, state: 'moved' },
      { 'to.connectionId': connectionId, state: 'copying' },
      { 'to.connectionId': connectionId, 'leftovers.0': { $exists: true } },
    ],
  }
}

/** The files kept at this place. */
export function atPlace(location: StorageLocation): Filter<StorageFile> {
  if (location.provider === 'local') return { 'location.provider': 'local' }
  if (location.provider === 's3')
    return { 'location.provider': 's3', 'location.connectionId': location.connectionId }
  if (location.provider === 'device')
    return {
      'location.provider': 'device',
      'location.userId': location.userId,
      'location.deviceId': location.deviceId,
    }

  return {
    'location.provider': 'managed',
    'location.bucket': location.bucket,
    'location.region': location.region,
    'location.endpoint': location.endpoint ?? { $exists: false },
  }
}

export function samePlace(a: StorageLocation, b: StorageLocation): boolean {
  if (a.provider === 'local' || b.provider === 'local') return a.provider === b.provider
  if (a.provider === 'device' || b.provider === 'device')
    return (
      a.provider === 'device' &&
      b.provider === 'device' &&
      a.userId === b.userId &&
      a.deviceId === b.deviceId &&
      a.teamId === b.teamId &&
      a.spaceId === b.spaceId
    )
  if (a.provider === 's3' || b.provider === 's3')
    return a.provider === b.provider && a.connectionId === b.connectionId

  return (
    a.provider === b.provider &&
    a.bucket === b.bucket &&
    a.region === b.region &&
    a.endpoint === b.endpoint
  )
}

/** A space changing payer: the old payer's move stops taking its files before it tries one. */
export async function dropPayerItems(
  spaceId: string,
  payerUserId: string,
  at: Date,
  session: ClientSession,
) {
  const fileIds = await storageFiles().distinct('_id', { spaceId }, { session })

  await storageMoveItems().updateMany(
    {
      payerUserId,
      fileId: { $in: fileIds },
      $or: [{ state: 'queued' }, { state: 'failed', retryAt: { $exists: true } }],
    },
    { $set: { state: 'skipped', reason: 'payer_changed', updatedAt: at }, $unset: { retryAt: '' } },
    { session },
  )
}
