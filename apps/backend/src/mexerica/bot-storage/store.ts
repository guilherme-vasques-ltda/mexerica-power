import { db } from '@/lib/db'

import type {
  StorageConnection,
  StorageFile,
  StorageQuota,
  StorageSpace,
  StorageUsage,
} from './types'

export const storageSpaces = () => db().collection<StorageSpace>('mexerica_storage_spaces')
export const storageFiles = () => db().collection<StorageFile>('mexerica_storage_files')
export const storageConnections = () =>
  db().collection<StorageConnection>('mexerica_storage_connections')
export const storageUsage = () => db().collection<StorageUsage>('mexerica_storage_usage')
export const storageQuotas = () => db().collection<StorageQuota>('mexerica_storage_quotas')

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
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}
