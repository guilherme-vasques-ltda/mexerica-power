import { bool, boundedInt, optional, optionalList } from './env'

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
  /** A person may keep their bots' files in their own bucket (R2, AWS S3, Backblaze B2). */
  s3: boolean
  /**
   * Other S3-compatible servers the operator allows (MinIO and the like), by origin. Only these
   * may be plain http or sit on a private network; every other address must be a known service.
   */
  s3Endpoints: string[]
  /** The id stamped on sealed bucket keys; the key itself is MEXERICA_BOT_STORAGE_ENCRYPTION_KEY. */
  encryptionKeyId: string
  /**
   * The operator's own bucket, where the files of a person without a bucket of their own go, or
   * null to keep them on the server's disk.
   */
  managed: ManagedBucket | null
  /**
   * What a person may keep in the operator's places when no quota of theirs says otherwise; null
   * for no limit. Unset, only a server meant for the operator's bucket has one, even while that
   * bucket is half set up: a server's own disk is bounded by the disk alone, as when self-hosted.
   */
  freeBytes: number | null
  /** Total bytes kept in the operator's places past which the server warns; null for never. */
  alertBytes: number | null
  /**
   * A bot's private files may stay on the computer its owner runs it on, when neither the
   * operator's bucket nor one of the person's own takes them.
   */
  device?: boolean
  /**
   * Drive documents may sit in the operator's bucket: only where the people using this server
   * contracted that bucket (MEP-427). Off, a document goes only to its payer's own bucket or host.
   */
  driveManaged?: boolean
  /** Drive documents may sit on this server's own disk: only for a self-hosted server that asks. */
  driveServerDisk?: boolean
  /** A person may delete one of their own archived Bots for good, with its files (MEP-1606). On unless turned off. */
  botDeletion?: boolean
  pageComments?: boolean
  pageLibrary?: boolean
  /** A person may make a public link of a Drive file, document or folder (MEP-2214). On unless turned off. */
  publicLinks?: boolean
  reviews?: boolean
  wikiSuggestions?: boolean
}

export type ManagedBucket = {
  endpoint: string
  bucket: string
  region: string
  accessKeyId: string
  secretAccessKey: string
}

const MiB = 1024 * 1024
const GiB = 1024 * MiB

function managedBucket(): ManagedBucket | null {
  if (!bool('MEXERICA_BOT_STORAGE_MANAGED', false)) return null
  const endpoint = optional('MEXERICA_BOT_STORAGE_MANAGED_ENDPOINT')
  const bucket = optional('MEXERICA_BOT_STORAGE_MANAGED_BUCKET')
  const accessKeyId = optional('MEXERICA_BOT_STORAGE_MANAGED_ACCESS_KEY_ID')
  const secretAccessKey = optional('MEXERICA_BOT_STORAGE_MANAGED_SECRET_ACCESS_KEY')
  const region = optional('MEXERICA_BOT_STORAGE_MANAGED_REGION')

  if (!endpoint || !bucket || !region || !accessKeyId || !secretAccessKey) return null

  return {
    endpoint: new URL(endpoint).origin,
    bucket,
    region,
    accessKeyId,
    secretAccessKey,
  }
}

/** While it is off, nothing else is read, so a bad value can never stop the server from starting. */
const OFF: MexericaBotStorageSettings = {
  enabled: false,
  shared: false,
  dir: '',
  maxFileBytes: 100 * MiB,
  trashDays: 30,
  concurrentUploads: 4,
  s3: false,
  s3Endpoints: [],
  encryptionKeyId: 'v1',
  managed: null,
  freeBytes: null,
  alertBytes: null,
  device: false,
  driveManaged: false,
  driveServerDisk: false,
  pageComments: false,
  pageLibrary: false,
  botDeletion: false,
  publicLinks: false,
  reviews: false,
  wikiSuggestions: false,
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
    // Without the key that seals a person's bucket keys, the option is not offered at all.
    s3:
      bool('MEXERICA_BOT_STORAGE_S3', false) &&
      Boolean(optional('MEXERICA_BOT_STORAGE_ENCRYPTION_KEY')),
    s3Endpoints: optionalList('MEXERICA_BOT_STORAGE_S3_ENDPOINTS'),
    encryptionKeyId: optional('MEXERICA_BOT_STORAGE_ENCRYPTION_KEY_ID') ?? 'v1',
    managed: managedBucket(),
    freeBytes: optional('MEXERICA_BOT_STORAGE_FREE_MB')
      ? boundedInt('MEXERICA_BOT_STORAGE_FREE_MB', 1024, { min: 0, max: 1_048_576 }) * MiB
      : bool('MEXERICA_BOT_STORAGE_MANAGED', false)
        ? 1024 * MiB
        : null,
    alertBytes: optional('MEXERICA_BOT_STORAGE_ALERT_GB')
      ? boundedInt('MEXERICA_BOT_STORAGE_ALERT_GB', 1, { min: 1, max: 1_048_576 }) * GiB
      : null,
    device: bool('MEXERICA_BOT_STORAGE_DEVICE', false),
    driveManaged: bool('MEXERICA_DRIVE_MANAGED', false),
    driveServerDisk: bool('MEXERICA_DRIVE_SERVER_DISK', false),
    pageComments: bool('MEXERICA_PAGE_COMMENTS', true),
    pageLibrary: bool('MEXERICA_PAGE_LIBRARY', true),
    botDeletion: bool('MEXERICA_BOT_DELETION', true),
    publicLinks: bool('MEXERICA_DRIVE_PUBLIC_LINKS', true),
    reviews: bool('MEXERICA_DRIVE_REVIEWS', true),
    wikiSuggestions: bool('MEXERICA_WIKI_SUGGESTIONS', true),
  }
}
