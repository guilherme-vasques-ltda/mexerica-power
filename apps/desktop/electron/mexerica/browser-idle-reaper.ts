/** Default idle time (15 minutes) before an unseen, unawaited agent tab is closed. */
export const DEFAULT_IDLE_TTL_MS = 15 * 60_000

/** How often the reaper checks tracked agent tabs for idleness. */
export const DEFAULT_SWEEP_INTERVAL_MS = 60_000

const DISABLED_VALUES = new Set(['0', 'false', 'off', 'no', 'disabled'])

export type IdleTabState = {
  lastActivityAt: number
  onScreen?: boolean
  awaited?: boolean
}

export type TrackedTabLike<TContents extends object> = {
  dockTab?: string
  opener?: TContents
  window: {
    isDestroyed(): boolean
    isVisible(): boolean
  }
}

export type IdleReaperOptions<TContents extends object, TTab> = {
  entries: () => Iterable<[TContents, TTab]>
  isOnScreen: (contents: TContents, tab: TTab) => boolean
  isAwaited: (contents: TContents, tab: TTab) => boolean
  close: (contents: TContents, tab: TTab) => Promise<void>
  ttlMs?: () => number
  intervalMs?: number
  now?: () => number
}

export type BrowserIdleReaper<TContents extends object> = {
  touch: (contents: TContents, at?: number) => void
  forget: (contents: TContents) => void
  lastActivityOf: (contents: TContents) => number | undefined
  sweep: (at?: number) => Promise<number>
  start: () => void
  stop: () => void
  isRunning: () => boolean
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

/** Pure idle check: never idle when disabled or when the tab is on screen or awaited for handoff. */
export function isIdle(tab: IdleTabState, now = Date.now(), ttlMs = resolveIdleTtlMs()): boolean {
  if (ttlMs <= 0) return false
  if (tab.onScreen || tab.awaited) return false

  return now - tab.lastActivityAt >= ttlMs
}

/**
 * True while a dock tab is on screen, a popup window is visible, or a popup's opener chain is on screen.
 */
export function isTrackedTabOnScreen<
  TContents extends object,
  TTab extends TrackedTabLike<TContents>,
>(
  tabs: ReadonlyMap<TContents, TTab>,
  onScreen: ReadonlySet<string>,
  tab: TTab,
  seen = new Set<TTab>(),
): boolean {
  if (seen.has(tab)) return false
  seen.add(tab)
  if (tab.dockTab) return onScreen.has(tab.dockTab)
  if (!tab.window.isDestroyed() && tab.window.isVisible()) return true
  const opener = tab.opener && tabs.get(tab.opener)

  return Boolean(opener && isTrackedTabOnScreen(tabs, onScreen, opener, seen))
}

/** True while a dock tab or a popup's opener chain is awaited by human handoff. */
export function isTrackedTabAwaited<
  TContents extends object,
  TTab extends TrackedTabLike<TContents>,
>(
  tabs: ReadonlyMap<TContents, TTab>,
  awaited: ReadonlyMap<string, unknown>,
  tab: TTab,
  seen = new Set<TTab>(),
): boolean {
  if (seen.has(tab)) return false
  seen.add(tab)
  if (tab.dockTab) return awaited.has(tab.dockTab)
  const opener = tab.opener && tabs.get(tab.opener)

  return Boolean(opener && isTrackedTabAwaited(tabs, awaited, opener, seen))
}

export type BeforeQuitTarget = {
  once?: (event: 'before-quit', listener: () => void) => unknown
  on?: (event: 'before-quit', listener: () => void) => unknown
}

/** Registers a cleanup hook on Electron's `before-quit` event when the target supports it. */
export function stopOnBeforeQuit(target: BeforeQuitTarget, stop: () => void): void {
  if (typeof target.once === 'function') {
    target.once('before-quit', stop)

    return
  }
  if (typeof target.on === 'function') {
    target.on('before-quit', stop)
  }
}

/**
 * Tracks last activity per agent browser tab and periodically closes idle tabs.
 * Uses an `.unref()` interval so it never keeps the process alive, and stops automatically
 * when no tabs remain or `stop()` is called.
 */
export function createBrowserIdleReaper<TContents extends object, TTab>(
  options: IdleReaperOptions<TContents, TTab>,
): BrowserIdleReaper<TContents> {
  const activity = new Map<TContents, number>()
  const clock = options.now ?? (() => Date.now())
  const getTtlMs = options.ttlMs ?? (() => resolveIdleTtlMs())
  const intervalMs = options.intervalMs ?? DEFAULT_SWEEP_INTERVAL_MS
  let timer: ReturnType<typeof setInterval> | null = null
  let sweeping = false

  function stop(): void {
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
    if (activity.size === 0) stop()
  }

  async function sweep(at?: number): Promise<number> {
    if (sweeping) return 0
    const ttl = getTtlMs()

    if (ttl <= 0) return 0
    sweeping = true
    let closed = 0

    try {
      const snapshot = [...options.entries()]

      for (const [contents, tab] of snapshot) {
        const lastActivityAt = activity.get(contents)

        if (lastActivityAt === undefined) continue
        const checkAt = at ?? clock()

        if (
          !isIdle(
            {
              lastActivityAt,
              onScreen: options.isOnScreen(contents, tab),
              awaited: options.isAwaited(contents, tab),
            },
            checkAt,
            ttl,
          )
        ) {
          continue
        }
        try {
          await options.close(contents, tab)
          activity.delete(contents)
          closed += 1
        } catch {
          // Best-effort close: a failing tab never blocks reaping the remaining idle tabs.
        }
      }
    } finally {
      sweeping = false
      if (activity.size === 0) stop()
    }

    return closed
  }

  return {
    touch,
    forget,
    lastActivityOf: (contents) => activity.get(contents),
    sweep,
    start,
    stop,
    isRunning: () => timer !== null,
  }
}
