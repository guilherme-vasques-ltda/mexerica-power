/** Default idle time (15 minutes) before an unseen, unawaited agent tab is closed. */
export const DEFAULT_IDLE_TTL_MS = 15 * 60_000

/** How often the reaper checks tracked agent tabs for idleness. */
export const DEFAULT_SWEEP_INTERVAL_MS = 60_000

const DISABLED_VALUES = new Set(['0', 'false', 'off', 'no', 'disabled'])

export type IdleTabState = {
  lastActivityAt: number
  onScreen?: boolean
  awaited?: boolean
  busy?: boolean
}

export type QuitLifecycleTarget = {
  on?: (event: 'will-quit', listener: () => void) => unknown
  off?: (event: 'will-quit', listener: () => void) => unknown
}

export type IdleCloseLease = {
  readonly requestId: string
  readonly signal: AbortSignal
  canClose: () => boolean
  isCommitted: () => boolean
  /** Atomically transitions pending -> committed if still eligible. Returns true only on commit. */
  commit: () => boolean
  /** Transitions pending -> revoked; returns false if already committed. */
  revoke: () => boolean
}

export type IdleReaperOptions<TContents extends object, TTab> = {
  entries: () => Iterable<[TContents, TTab]>
  isOnScreen: (contents: TContents, tab: TTab) => boolean
  isAwaited: (contents: TContents, tab: TTab) => boolean
  isBusy?: (contents: TContents, tab: TTab) => boolean
  ancestors?: (contents: TContents) => Iterable<TContents>
  descendants?: (contents: TContents, tab: TTab) => Iterable<[TContents, TTab]>
  close: (contents: TContents, tab: TTab, lease: IdleCloseLease) => Promise<boolean>
  ttlMs?: () => number
  intervalMs?: number
  now?: () => number
}

export type BrowserIdleReaper<TContents extends object> = {
  touch: (contents: TContents, at?: number) => void
  forget: (contents: TContents) => void
  hasPendingClose: (contents: TContents) => boolean
  cancelPendingClose: (contents: TContents) => void
  awaitPendingClose: (contents: TContents) => Promise<void>
  beginActivity: (contents: TContents, at?: number) => () => void
  withActivity: <T>(contents: TContents, work: () => Promise<T>) => Promise<T>
  isInFlight: (contents: TContents) => boolean
  lastActivityOf: (contents: TContents) => number | undefined
  sweep: (at?: number) => Promise<number>
  start: () => void
  resume: () => void
  stop: () => void
  isRunning: () => boolean
  isStopped: () => boolean
}

/**
 * Resolves the idle TTL in milliseconds from `MEXERICA_BROWSER_IDLE_TTL_MS`.
 * Returns `0` when explicitly disabled; falls back to `DEFAULT_IDLE_TTL_MS` on missing/invalid input.
 */
export function resolveIdleTtlMs(raw = process.env.MEXERICA_BROWSER_IDLE_TTL_MS): number {
  const trimmed = raw?.trim().toLowerCase()

  if (!trimmed) return DEFAULT_IDLE_TTL_MS
  if (DISABLED_VALUES.has(trimmed)) return 0
  const parsed = Number(trimmed)

  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_IDLE_TTL_MS

  return Math.floor(parsed)
}

/** Pure idle check: never idle when disabled or when the tab is on screen, awaited, or busy. */
export function isIdle(tab: IdleTabState, now = Date.now(), ttlMs = resolveIdleTtlMs()): boolean {
  if (ttlMs <= 0) return false
  if (tab.onScreen || tab.awaited || tab.busy) return false

  return now - tab.lastActivityAt >= ttlMs
}

function noop(): void {
  // Lifecycle target does not emit will-quit.
}

/**
 * Registers a cleanup hook on Electron's `will-quit` event (never `before-quit`, which a window
 * can cancel). Uses `on` rather than `once` so teardown still fires if a quit is aborted and retried.
 */
export function createIdleCloseLease(
  requestId: string,
  isStillEligible: () => boolean,
): IdleCloseLease {
  const controller = new AbortController()
  let state: 'pending' | 'revoked' | 'committed' = 'pending'
  const canClose = () => state !== 'revoked' && !controller.signal.aborted && isStillEligible()

  return {
    requestId,
    signal: controller.signal,
    canClose,
    isCommitted: () => state === 'committed',
    commit: () => {
      if (state !== 'pending') return false
      if (!canClose()) {
        state = 'revoked'
        controller.abort()

        return false
      }
      state = 'committed'

      return true
    },
    revoke: () => {
      if (state === 'committed') return false
      if (state === 'pending') {
        state = 'revoked'
        controller.abort()
      }

      return true
    },
  }
}

export function stopOnWillQuit(target: QuitLifecycleTarget, stop: () => void): () => void {
  if (typeof target.on !== 'function') return noop
  target.on('will-quit', stop)

  return () => {
    target.off?.('will-quit', stop)
  }
}
