import { config } from '@/config'

import { connectionProvider, placeFile } from './connections'
import { BotStorageError } from './errors'
import { S3BucketProvider } from './providers/s3'
import { LocalDiskProvider } from './providers/local'
import { limitFor } from './quota'
import { botStorageRoot } from './root'

import type { BotStorageContext } from './files'
import type { BotStorageProvider } from './provider'
import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'
import type { StorageLocation } from './types'

let managed: { key: string; provider: BotStorageProvider } | undefined

/** The operator's own bucket, opened once with the server's keys. */
function managedProvider(settings: MexericaBotStorageSettings, location: StorageLocation) {
  const bucket = settings.managed

  if (location.provider !== 'managed' || bucket?.bucket !== location.bucket)
    throw new BotStorageError(503, 'storage_provider_unavailable', 'This storage is not available')
  const key = JSON.stringify(bucket)

  if (managed?.key !== key)
    managed = {
      key,
      provider: new S3BucketProvider({ kind: 'managed', ...bucket, lookup: 'system' }),
    }

  return managed.provider
}

/** Where files go and the limits they follow, from the operator's settings. */
export function storageContext(
  settings: MexericaBotStorageSettings = config.mexericaBotStorage,
): BotStorageContext {
  const free = settings.managed ? settings.freeBytes : null

  return {
    provider: new LocalDiskProvider(botStorageRoot(settings.dir)),
    providers: (location) =>
      location.provider === 'managed'
        ? Promise.resolve(managedProvider(settings, location))
        : connectionProvider(settings, location),
    ...(settings.s3 || settings.managed ? { place: (space) => placeFile(settings, space) } : {}),
    limit: (userId) => limitFor(userId, free),
    maxFileBytes: settings.maxFileBytes,
    trashDays: settings.trashDays,
  }
}
