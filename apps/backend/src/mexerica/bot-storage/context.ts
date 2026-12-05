import { config } from '@/config'

import { connectionProvider, placeFile } from './connections'
import { LocalDiskProvider } from './providers/local'
import { botStorageRoot } from './root'

import type { BotStorageContext } from './files'
import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'

/** Where files go and the limits they follow, from the operator's settings. */
export function storageContext(
  settings: MexericaBotStorageSettings = config.mexericaBotStorage,
): BotStorageContext {
  return {
    provider: new LocalDiskProvider(botStorageRoot(settings.dir)),
    providers: (location) => connectionProvider(settings, location),
    ...(settings.s3 ? { place: (space) => placeFile(settings, space) } : {}),
    maxFileBytes: settings.maxFileBytes,
    trashDays: settings.trashDays,
  }
}
