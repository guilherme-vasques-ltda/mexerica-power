// The limits of the files kept for each round (MEP-1305), in one place.
const MB = 1024 * 1024
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

export const LIMITS = {
  fileBytes: 5 * MB,
  entries: 50_000,
  depth: 40,
  filesPerTurn: 2_000,
  folderBytes: 500 * MB,
  totalBytes: 2048 * MB,
  freeBytes: 2048 * MB,
  holdMs: 2_000,
  looseMs: 35 * MINUTE,
  looseCheckMs: 30_000,
  retentionMs: 7 * DAY,
  blobGraceMs: 60 * MINUTE,
}

export type Limits = typeof LIMITS

/** Folders a scan never enters: tools rebuild them, and a repository keeps its own history. */
export const SKIPPED_NAMES = new Set([
  '.git',
  '.hg',
  '.svn',
  'node_modules',
  '.venv',
  'venv',
  '__pycache__',
  '.next',
  '.turbo',
  '.gradle',
  '.DS_Store',
  'Thumbs.db',
])

export const RESTORE_PREFIX = '.mexerica-restore-'

/** Files that usually hold a password or a key: their content is never kept. */
export const isSecretName = (name: string) => {
  const lower = name.toLowerCase()

  return (
    lower.startsWith('.env') ||
    lower.startsWith('id_rsa') ||
    lower === '.npmrc' ||
    lower.endsWith('.pem') ||
    lower.endsWith('.key')
  )
}
