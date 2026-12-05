import { db } from '@/lib/db'

import type { StorageDeletion } from './deletions'
import type {
  StorageConnection,
  StorageConnectionHead,
  StorageFile,
  StorageQuota,
  StorageSpace,
  StorageUsage,
} from './types'

export const storageSpaces = () => db().collection<StorageSpace>('mexerica_storage_spaces')
export const storageFiles = () => db().collection<StorageFile>('mexerica_storage_files')
export const storageConnections = () =>
  db().collection<StorageConnection>('mexerica_storage_connections')
export const storageConnectionHeads = () =>
  db().collection<StorageConnectionHead>('mexerica_storage_connection_heads')
export const storageUsage = () => db().collection<StorageUsage>('mexerica_storage_usage')
export const storageQuotas = () => db().collection<StorageQuota>('mexerica_storage_quotas')
/** When the operator was last warned about the usage of their places, shared by every process. */
export const storageAlerts = () =>
  db().collection<{ _id: 'usage'; at: Date }>('mexerica_storage_alerts')
/** A bot's requests to delete files for good, open until the person answers or a day passes. */
export const storageDeletions = () => db().collection<StorageDeletion>('mexerica_storage_deletions')
/**
 * The transfer batches already copied into a bot's space, kept past the batches' own life; one
 * whose copy failed waits until `retryAfter`, so it never holds back the batches behind it.
 */
export const storageTransferSweeps = () =>
  db().collection<{
    _id: string
    at: Date
    expiresAt: Date
    retryAfter?: Date
    attempts?: number
  }>('mexerica_storage_transfer_sweeps')

let indexes: Promise<unknown> | undefined

/** Built on first use, so nothing changes at boot while the feature is off. */
export function ensureBotStorageIndexes(): Promise<unknown> {
  indexes ??= Promise.all([
    storageSpaces().createIndex({ teamId: 1, kind: 1, ref: 1 }, { unique: true }),
    storageSpaces().createIndex({ payerUserId: 1 }),
    storageFiles().createIndex({ spaceId: 1, folder: 1, name: 1 }),
    storageFiles().createIndex({ teamId: 1 }),
    storageFiles().createIndex(
      { purgeAfter: 1 },
      { partialFilterExpression: { purgeAfter: { $exists: true } } },
    ),
    storageFiles().createIndex(
      { 'origin.transferItemId': 1, spaceId: 1 },
      { unique: true, partialFilterExpression: { 'origin.kind': 'transfer' } },
    ),
    storageConnections().createIndex({ teamId: 1, userId: 1 }),
    // One connection per person, team and bucket; the head says which one takes new files.
    storageConnections().createIndex(
      { teamId: 1, userId: 1, service: 1, bucket: 1, region: 1, endpoint: 1 },
      { unique: true },
    ),
    storageConnections().createIndex(
      { idleSince: 1 },
      { partialFilterExpression: { idleSince: { $exists: true } } },
    ),
    storageConnectionHeads().createIndex({ connectionId: 1 }),
    storageFiles().createIndex(
      { 'location.connectionId': 1 },
      { partialFilterExpression: { 'location.connectionId': { $exists: true } } },
    ),
    storageFiles().createIndex({ state: 1, updatedAt: 1 }),
    storageTransferSweeps().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    storageDeletions().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    storageDeletions().createIndex({ spaceId: 1, createdAt: -1 }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}
