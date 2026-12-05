import { bool, optional } from './env'

/**
 * Per-bot storage (MEP-180): a permanent space per bot on top of the temporary transfers. Off
 * unless set; the apps ask the server before showing anything. No quota or price lives here: a
 * limit only ever comes from the database or the operator, and the default is no limit.
 */
export type MexericaBotStorageSettings = {
  enabled: boolean
  /** Where the disk provider keeps files; empty means ~/.mexerica/storage on the server host. */
  dir: string
}

export function mexericaBotStorageConfig(): MexericaBotStorageSettings {
  return {
    enabled: bool('MEXERICA_BOT_STORAGE', false),
    dir: optional('MEXERICA_BOT_STORAGE_DIR') ?? '',
  }
}
