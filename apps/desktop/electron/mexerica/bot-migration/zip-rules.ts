// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

// Keep in sync with BUNDLE_LIMITS and bundlePath in the backend bot-import manifest.
export const limits = {
  uploadBytes: 100_000_000,
  expandedBytes: 500 * 1024 * 1024,
  fileBytes: 25 * 1024 * 1024,
  manifestBytes: 5 * 1024 * 1024,
  entries: 10_000,
  ratio: 100,
} as const

export class MigrationZipLimitError extends Error {
  override name = 'MigrationZipLimitError'
  readonly code = 'MIGRATION_ZIP_LIMIT'
}

const manifests = new Set(['manifest.json', 'openbot-import.json', 'openbot-transfer.json'])

export function checkSize(name: string, size: number, total: number) {
  if (size > limits.fileBytes) throw new MigrationZipLimitError('ZIP file too large')
  if (manifests.has(name) && size > limits.manifestBytes)
    throw new MigrationZipLimitError('ZIP manifest too large')
  if (total > limits.expandedBytes) throw new MigrationZipLimitError('ZIP expanded size exceeded')
}

function unsafePart(part: string) {
  return (
    !part ||
    part === '.' ||
    part === '..' ||
    /[. ]$/u.test(part) ||
    /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part) ||
    /^(?:\.env.*|\.git|node_modules)$/iu.test(part)
  )
}

export function bundlePath(path: string): boolean {
  return (
    path.length <= 512 &&
    !/[\\:\p{Cc}\p{Cs}\uFEFF]/u.test(path) &&
    !path.split('/').some(unsafePart) &&
    !/(?:private.*key|\.(?:zip|tar|tgz|gz|7z|rar|pem|key))$/iu.test(path)
  )
}

export function checkPath(path: string) {
  if (path.length > 512) throw new MigrationZipLimitError('ZIP path too long')
  if (!bundlePath(path)) throw new Error('Unsafe ZIP path')
}

// Use code-unit order so retries and path checks are independent of locale.
export function comparePaths(a: string, b: string) {
  if (a === b) return 0

  return a < b ? -1 : 1
}

// Add a slash to files, too, so all descendants sort immediately after their parent.
export function checkPaths(names: Iterable<string>, allowDirectories = false) {
  const directories = new Map<string, boolean>()

  for (const name of names) {
    const directory = allowDirectories && name.endsWith('/')
    const path = directory ? name.slice(0, -1) : name

    checkPath(path)
    const normalized = `${path.normalize('NFC').toLowerCase()}/`

    if (directories.has(normalized)) throw new Error('Duplicate ZIP path')
    directories.set(normalized, directory)
  }
  let file: string | undefined

  for (const path of [...directories.keys()].sort(comparePaths)) {
    if (file && path.startsWith(file)) throw new Error('ZIP file used as a directory')
    if (!directories.get(path)) file = path
  }
}

export function checkManifest(names: Iterable<string>) {
  let count = 0

  for (const name of names) if (manifests.has(name)) count++
  if (count !== 1) throw new Error('Missing or ambiguous ZIP manifest')
}
