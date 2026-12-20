// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export const CHUNK_RELOAD_STORAGE_KEY = 'mexerica.chunkReloadAt'
export const CHUNK_RELOAD_COOLDOWN_MS = 60 * 60 * 1000

export type ChunkReloadStorage = Pick<Storage, 'getItem' | 'setItem'>

export type ChunkReloadOptions = {
  now?: () => number
  storage?: ChunkReloadStorage | null
  reload?: () => void
  cooldownMs?: number
  bypassInFlightGuard?: boolean
}

type StoredTimestamp = { ok: false } | { ok: true; value: number | null }

const CHUNK_ERROR_PATTERNS: readonly RegExp[] = [
  /failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /importing a module script failed/i,
  /unable to preload css/i,
  /loading (?:css )?chunk [\w-]+ failed/i,
]

let inFlightReload = false

export function resetChunkReloadGuardForTests(): void {
  inFlightReload = false
}

function readErrorShape(
  value: unknown,
): { name?: string; message?: string; cause?: unknown } | null {
  if (typeof value !== 'object' || value === null) return null
  const record = value as Record<string, unknown>

  return {
    name: typeof record.name === 'string' ? record.name : undefined,
    message: typeof record.message === 'string' ? record.message : undefined,
    cause: record.cause,
  }
}

function matchesChunkError(value: unknown, depth: number): boolean {
  if (depth > 2 || value == null) return false
  if (typeof value === 'string') return CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(value))

  const shape = readErrorShape(value)

  if (!shape) return false
  if (shape.name === 'ChunkLoadError') return true
  const { message } = shape

  if (message && CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(message))) return true

  return shape.cause !== undefined && matchesChunkError(shape.cause, depth + 1)
}

export function isChunkLoadError(error: unknown): boolean {
  return matchesChunkError(error, 0)
}

function defaultStorage(): ChunkReloadStorage | null {
  if (typeof window === 'undefined') return null
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

function resolveStorage(options?: ChunkReloadOptions): ChunkReloadStorage | null {
  if (options && 'storage' in options) return options.storage ?? null

  return defaultStorage()
}

function defaultReload(): void {
  if (typeof window !== 'undefined') window.location.reload()
}

function readStoredTimestamp(storage: ChunkReloadStorage): StoredTimestamp {
  try {
    const raw = storage.getItem(CHUNK_RELOAD_STORAGE_KEY)

    if (!raw) return { ok: true, value: null }
    const parsed = Number(raw)

    return { ok: true, value: Number.isFinite(parsed) && parsed > 0 ? parsed : null }
  } catch {
    return { ok: false }
  }
}

function canAutoReload(storage: ChunkReloadStorage, now: number, cooldownMs: number): boolean {
  const stored = readStoredTimestamp(storage)

  // Missing or unreadable sessionStorage must never auto-reload, or a restricted
  // storage context would spin into an infinite reload loop.
  if (!stored.ok) return false
  if (stored.value === null) return true

  return now < stored.value || now - stored.value >= cooldownMs
}

export function tryChunkReload(options?: ChunkReloadOptions): boolean {
  const bypassGuard = Boolean(options?.bypassInFlightGuard)

  if (!bypassGuard && inFlightReload) return false

  const storage = resolveStorage(options)

  if (!storage) return false

  const now = options?.now ? options.now() : Date.now()
  const cooldownMs = options?.cooldownMs ?? CHUNK_RELOAD_COOLDOWN_MS

  if (!canAutoReload(storage, now, cooldownMs)) return false

  try {
    storage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now))
  } catch {
    return false
  }

  if (!bypassGuard) inFlightReload = true

  const reload = options?.reload ?? defaultReload

  reload()

  return true
}

function noopCleanup(): void {
  /* No window event target to detach from. */
}

export function installChunkPreloadRecovery(
  target?: Pick<Window, 'addEventListener' | 'removeEventListener'>,
  options?: ChunkReloadOptions,
): () => void {
  const host = target ?? (typeof window !== 'undefined' ? window : undefined)

  if (!host) return noopCleanup

  const onPreloadError = (event: Event) => {
    if (tryChunkReload(options)) event.preventDefault()
  }

  host.addEventListener('vite:preloadError', onPreloadError)

  return () => {
    host.removeEventListener('vite:preloadError', onPreloadError)
  }
}
