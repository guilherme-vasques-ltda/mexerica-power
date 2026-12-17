import { descendantsOf, isTrackedTabAwaited, isTrackedTabOnScreen } from './browser-tab-tree.ts'

import type { TrackedTabLike } from './browser-tab-tree.ts'

export { descendantsOf, isTrackedTabAwaited, isTrackedTabOnScreen }
export type { TrackedTabLike }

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

export type IdleReaperOptions<TContents extends object, TTab> = {
  entries: () => Iterable<[TContents, TTab]>
  isOnScreen: (contents: TContents, tab: TTab) => boolean
  isAwaited: (contents: TContents, tab: TTab) => boolean
  isBusy?: (contents: TContents, tab: TTab) => boolean
  descendants?: (contents: TContents, tab: TTab) => Iterable<[TContents, TTab]>
  close: (contents: TContents, tab: TTab, signal: AbortSignal) => Promise<boolean>
  ttlMs?: () => number
  intervalMs?: number
  now?: () => number
}

export type BrowserIdleReaper<TContents extends object> = {
  touch: (contents: TContents, at?: number) => void
  forget: (contents: TContents) => void
  beginActivity: (contents: TContents, at?: number) => () => void
  withActivity: <T>(contents: TContents, work: () => Promise<T>) => Promise<T>
  isInFlight: (contents: TContents) => boolean
  lastActivityOf: (contents: TContents) => number | undefined
  sweep: (at?: number) => Promise<number>
  start: () => void
  stop: () => void
  isRunning: () => boolean
}

export type QuitLifecycleTarget = {
  on?: (event: 'will-quit', listener: () => void) => unknown
  off?: (event: 'will-quit', listener: () => void) => unknown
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
export function stopOnWillQuit(target: QuitLifecycleTarget, stop: () => void): () => void {
  if (typeof target.on !== 'function') return noop
  target.on('will-quit', stop)

  return () => {
    target.off?.('will-quit', stop)
  }
}

/**
 * Tracks last activity per agent browser tab and periodically closes idle tabs.
 * Uses an `.unref()` interval so it never keeps the process alive, protects tabs with in-flight
 * operations or active/visible descendants, aborts in-flight sweeps on `stop()`, and resumes
 * cleanly if activity returns after an aborted shutdown.
 */
export function createBrowserIdleReaper<TContents extends object, TTab>(
  options: IdleReaperOptions<TContents, TTab>,
): BrowserIdleReaper<TContents> {
  const activity = new Map<TContents, number>()
  const inFlight = new Map<TContents, number>()
  const clock = options.now ?? (() => Date.now())
  const getTtlMs = options.ttlMs ?? (() => resolveIdleTtlMs())
  const intervalMs = options.intervalMs ?? DEFAULT_SWEEP_INTERVAL_MS
  let timer: ReturnType<typeof setInterval> | null = null
  let sweeping = false
  let epoch = 0
  let activeSweepController: AbortController | null = null

  function stop(): void {
    epoch += 1
    if (activeSweepController) {
      activeSweepController.abort()
      activeSweepController = null
    }
    if (!timer) return
    clearInterval(timer)
    timer = null
  }

  function start(): void {
    if (timer || intervalMs <= 0) return
    timer = setInterval(() => {
      void sweep()
    }, intervalMs)
    if (typeof timer === 'object' && 'unref' in timer && typeof timer.unref === 'function') {
      timer.unref()
    }
  }

  function touch(contents: TContents, at = clock()): void {
    activity.set(contents, at)
    start()
  }

  function forget(contents: TContents): void {
    activity.delete(contents)
    inFlight.delete(contents)
    if (activity.size === 0) stop()
  }

  function isInFlight(contents: TContents): boolean {
    return (inFlight.get(contents) ?? 0) > 0
  }

  function beginActivity(contents: TContents, at?: number): () => void {
    inFlight.set(contents, (inFlight.get(contents) ?? 0) + 1)
    touch(contents, at)
    let released = false

    return () => {
      if (released) return
      released = true
      const remaining = (inFlight.get(contents) ?? 0) - 1

      if (remaining <= 0) inFlight.delete(contents)
      else inFlight.set(contents, remaining)
      if (activity.has(contents)) touch(contents)
    }
  }

  async function withActivity<T>(contents: TContents, work: () => Promise<T>): Promise<T> {
    const release = beginActivity(contents)

    try {
      return await work()
    } finally {
      release()
    }
  }

  function isBusyNow(contents: TContents, tab: TTab): boolean {
    return isInFlight(contents) || Boolean(options.isBusy?.(contents, tab))
  }

  function hasProtectedOrRecentDescendant(
    contents: TContents,
    tab: TTab,
    checkAt: number,
    ttl: number,
  ): boolean {
    if (!options.descendants) return false
    for (const [descContents, descTab] of options.descendants(contents, tab)) {
      if (
        options.isOnScreen(descContents, descTab) ||
        options.isAwaited(descContents, descTab) ||
        isBusyNow(descContents, descTab)
      ) {
        return true
      }
      const descLast = activity.get(descContents)

      if (descLast !== undefined && checkAt - descLast < ttl) return true
    }

    return false
  }

  function isEligibleToReap(contents: TContents, tab: TTab, checkAt: number, ttl: number): boolean {
    const lastActivityAt = activity.get(contents)

    if (lastActivityAt === undefined) return false
    const idle = isIdle(
      {
        lastActivityAt,
        onScreen: options.isOnScreen(contents, tab),
        awaited: options.isAwaited(contents, tab),
        busy: isBusyNow(contents, tab),
      },
      checkAt,
      ttl,
    )

    return idle && !hasProtectedOrRecentDescendant(contents, tab, checkAt, ttl)
  }

  async function sweep(at?: number): Promise<number> {
    if (sweeping) return 0
    const ttl = getTtlMs()

    if (ttl <= 0) return 0
    sweeping = true
    const runEpoch = epoch
    const controller = new AbortController()
    const aborted = () => epoch !== runEpoch || controller.signal.aborted

    activeSweepController = controller
    let closed = 0

    try {
      for (const [contents, tab] of [...options.entries()]) {
        if (aborted()) break
        if (!isEligibleToReap(contents, tab, at ?? clock(), ttl)) continue
        try {
          const didClose = await options.close(contents, tab, controller.signal)

          if (aborted()) break
          if (didClose) {
            activity.delete(contents)
            inFlight.delete(contents)
            closed += 1
          }
        } catch {
          // Best-effort close: a failing tab never blocks reaping the remaining idle tabs.
        }
      }
    } finally {
      if (activeSweepController === controller) activeSweepController = null
      sweeping = false
      if (activity.size === 0) stop()
    }

    return closed
  }

  return {
    touch,
    forget,
    beginActivity,
    withActivity,
    isInFlight,
    lastActivityOf: (contents) => activity.get(contents),
    sweep,
    start,
    stop,
    isRunning: () => timer !== null,
  }
}
