// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { db } from '@/lib/db'

import type { StorageDeletion } from './deletions'
import type {
  StorageConnection,
  StorageConnectionHead,
  StorageFile,
  StorageMove,
  StorageMoveItem,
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
/** A person's moves of their files to another place, and each file's step in one. */
export const storageMoves = () => db().collection<StorageMove>('mexerica_storage_moves')
export const storageMoveItems = () =>
  db().collection<StorageMoveItem>('mexerica_storage_move_items')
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
    // Transfer items whose organized copy is durably stored, MEP-392: the temporary object of
    // group+item may be deleted once delivery was also confirmed for it.
    copiedItemIds?: string[]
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
    // One saved copy of a Captain's delivery in a person's space.
    storageFiles().createIndex(
      { spaceId: 1, 'origin.delivery': 1 },
      {
        unique: true,
        partialFilterExpression: { 'origin.kind': 'capy', 'origin.delivery': { $exists: true } },
      },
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
    storageFiles().createIndex(
      { 'origin.staged': 1, updatedAt: 1 },
      { partialFilterExpression: { 'origin.staged': true } },
    ),
    // A move never removes a copy a file still points to; it asks by key.
    storageFiles().createIndex({ objectKey: 1 }),
    storageTransferSweeps().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    storageDeletions().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    storageDeletions().createIndex({ spaceId: 1, createdAt: -1 }),
    storageMoves().createIndex(
      { teamId: 1, payerUserId: 1 },
      { unique: true, partialFilterExpression: { active: true } },
    ),
    storageMoves().createIndex({ state: 1 }),
    storageMoves().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    storageMoves().createIndex({ payerUserId: 1 }),
    storageMoveItems().createIndex({ moveId: 1, state: 1 }),
    storageMoveItems().createIndex({ teamId: 1 }),
    storageMoveItems().createIndex({ payerUserId: 1 }),
    storageMoveItems().createIndex({ state: 1, updatedAt: 1 }),
    storageMoveItems().createIndex(
      { 'leftovers.after': 1 },
      { partialFilterExpression: { 'leftovers.0': { $exists: true } } },
    ),
    storageMoveItems().createIndex(
      { 'from.connectionId': 1 },
      { partialFilterExpression: { 'from.connectionId': { $exists: true } } },
    ),
    storageMoveItems().createIndex(
      { 'to.connectionId': 1 },
      { partialFilterExpression: { 'to.connectionId': { $exists: true } } },
    ),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}
