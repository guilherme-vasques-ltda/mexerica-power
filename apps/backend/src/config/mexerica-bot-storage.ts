import { bool, boundedInt, optional } from './env'

/**
 * Per-bot storage (MEP-180): a permanent space per bot on top of the temporary transfers. Off
 * unless set; the apps ask the server before showing anything. No quota or price lives here: a
 * limit only ever comes from the database or the operator.
 */
export type MexericaBotStorageSettings = {
  enabled: boolean
  /** Group and team spaces, on top of the bots' private ones. */
  shared: boolean
  /** Where the disk provider keeps files; empty means ~/.mexerica/storage on the server host. */
  dir: string
  /** The largest file one upload may carry. */
  maxFileBytes: number
  /** How long a file stays in the trash before it is deleted for good. */
  trashDays: number
  /** Uploads the disk provider receives at once per server; the rest wait for a free slot. */
  concurrentUploads: number
}

const MiB = 1024 * 1024

/** While it is off, nothing else is read, so a bad value can never stop the server from starting. */
const OFF: MexericaBotStorageSettings = {
  enabled: false,
  shared: false,
  dir: '',
  maxFileBytes: 100 * MiB,
  trashDays: 30,
  concurrentUploads: 4,
}

export function mexericaBotStorageConfig(): MexericaBotStorageSettings {
  if (!bool('MEXERICA_BOT_STORAGE', false)) return OFF

  return {
    enabled: true,
    shared: bool('MEXERICA_BOT_STORAGE_SHARED', false),
    dir: optional('MEXERICA_BOT_STORAGE_DIR') ?? '',
    maxFileBytes: boundedInt('MEXERICA_BOT_STORAGE_MAX_FILE_MB', 100, { min: 1, max: 5120 }) * MiB,
    trashDays: boundedInt('MEXERICA_BOT_STORAGE_TRASH_DAYS', 30, { min: 1, max: 365 }),
    concurrentUploads: boundedInt('MEXERICA_BOT_STORAGE_CONCURRENT_UPLOADS', 4, {
      min: 1,
      max: 64,
    }),
  }
}
