import { config } from '@/config'

import { placeDocument } from '../drive/place'

import { connectionProvider, placeFile } from './connections'
import { deviceProvider } from './device'
import { BotStorageError } from './errors'
import { S3BucketProvider } from './providers/s3'
import { LocalDiskProvider } from './providers/local'
import { limitFor } from './quota'
import { botStorageRoot } from './root'

import type { ConnectionDeps } from './connections'
import type { BotStorageContext } from './files'
import type { BotStorageProvider } from './provider'
import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'
import type { StorageLocation } from './types'

let managed: { key: string; provider: BotStorageProvider } | undefined

/** The operator's own bucket, opened once with the server's keys. */
function managedProvider(settings: MexericaBotStorageSettings, location: StorageLocation) {
  const bucket = settings.managed

  if (
    location.provider !== 'managed' ||
    bucket?.bucket !== location.bucket ||
    bucket.region !== location.region ||
    bucket.endpoint !== location.endpoint
  )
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
  deps: ConnectionDeps = {},
): BotStorageContext {
  // Without a quota row, everyone gets the free room, on the operator's bucket or on this disk.
  const free = settings.freeBytes

  return {
    provider: new LocalDiskProvider(botStorageRoot(settings.dir)),
    providers: async (location) => {
      if (location.provider === 'managed') return managedProvider(settings, location)
      if (location.provider === 'device')
        return deviceProvider(location, settings.maxFileBytes, deps.device)

      return await connectionProvider(settings, location, deps)
    },
    ...(settings.s3 || settings.managed || settings.device
      ? { place: (space, session) => placeFile(settings, space, session, deps.device) }
      : {}),
    documentPlace: (hint) => (space, session) =>
      placeDocument(settings, space, hint, session, deps.device),
    limit: (userId) => limitFor(userId, free),
    maxFileBytes: settings.maxFileBytes,
    trashDays: settings.trashDays,
  }
}
