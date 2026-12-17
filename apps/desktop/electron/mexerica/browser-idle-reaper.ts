import {
  DEFAULT_IDLE_TTL_MS,
  DEFAULT_SWEEP_INTERVAL_MS,
  isIdle,
  resolveIdleTtlMs,
  stopOnWillQuit,
} from './browser-idle-policy.ts'
import {
  ancestorsOf,
  descendantsOf,
  isTrackedTabAwaited,
  isTrackedTabOnScreen,
} from './browser-tab-tree.ts'

import type {
  BrowserIdleReaper,
  IdleReaperOptions,
  IdleTabState,
  QuitLifecycleTarget,
} from './browser-idle-policy.ts'
import type { TrackedTabLike } from './browser-tab-tree.ts'

export {
  ancestorsOf,
  DEFAULT_IDLE_TTL_MS,
  DEFAULT_SWEEP_INTERVAL_MS,
  descendantsOf,
  isIdle,
  isTrackedTabAwaited,
  isTrackedTabOnScreen,
  resolveIdleTtlMs,
  stopOnWillQuit,
}
export type {
  BrowserIdleReaper,
  IdleReaperOptions,
  IdleTabState,
  QuitLifecycleTarget,
  TrackedTabLike,
}

type PendingClose = {
  controller: AbortController
  promise: Promise<boolean>
}

/**
 * Tracks last activity per agent browser tab and periodically closes idle tabs.
 * Coordinates pending closes with incoming commands and descendant popups, stays paused after
 * `stop()` until an explicit `start()`/`resume()`, and uses an `.unref()` interval.
 */
export function createBrowserIdleReaper<TContents extends object, TTab>(
  options: IdleReaperOptions<TContents, TTab>,
): BrowserIdleReaper<TContents> {
  const activity = new Map<TContents, number>()
  const inFlight = new Map<TContents, number>()
  const pendingCloses = new Map<TContents, PendingClose>()
  const clock = options.now ?? (() => Date.now())
  const getTtlMs = options.ttlMs ?? (() => resolveIdleTtlMs())
  const intervalMs = options.intervalMs ?? DEFAULT_SWEEP_INTERVAL_MS
  let timer: ReturnType<typeof setInterval> | null = null
  let sweeping = false
  let stopped = false
  let epoch = 0
  let activeSweepController: AbortController | null = null

  function clearTimer(): void {
    if (!timer) return
    clearInterval(timer)
    timer = null
  }

  function ensureTimer(): void {
    if (stopped || timer || intervalMs <= 0 || activity.size === 0) return
    timer = setInterval(() => {
      void sweep()
    }, intervalMs)
    if (typeof timer === 'object' && 'unref' in timer && typeof timer.unref === 'function') {
      timer.unref()
    }
  }

  function stop(): void {
    stopped = true
    epoch += 1
    if (activeSweepController) {
      activeSweepController.abort()
      activeSweepController = null
    }
    for (const pending of pendingCloses.values()) pending.controller.abort()
    clearTimer()
  }

  function start(): void {
    stopped = false
    ensureTimer()
  }

  function selfAndAncestors(contents: TContents): TContents[] {
    return options.ancestors ? [contents, ...options.ancestors(contents)] : [contents]
  }

  function hasPendingClose(contents: TContents): boolean {
    return selfAndAncestors(contents).some((target) => pendingCloses.has(target))
  }

  function cancelPendingClose(contents: TContents): void {
    for (const target of selfAndAncestors(contents)) pendingCloses.get(target)?.controller.abort()
  }

  async function awaitPendingClose(contents: TContents): Promise<void> {
    const waiting: Promise<boolean>[] = []

    for (const target of selfAndAncestors(contents)) {
      const pending = pendingCloses.get(target)

      if (!pending) continue
      pending.controller.abort()
      waiting.push(pending.promise)
    }
    if (waiting.length > 0) await Promise.allSettled(waiting)
  }

  function touch(contents: TContents, at = clock()): void {
    activity.set(contents, at)
    cancelPendingClose(contents)
    ensureTimer()
  }

  function forget(contents: TContents): void {
    activity.delete(contents)
    inFlight.delete(contents)
    if (activity.size === 0) clearTimer()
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

  async function closeOne(args: {
    contents: TContents
    tab: TTab
    runEpoch: number
    sweepSignal: AbortSignal
    at: number | undefined
    ttl: number
  }): Promise<boolean> {
    const { contents, tab, runEpoch, sweepSignal, at, ttl } = args
    const closeController = new AbortController()
    const canClose = () =>
      !stopped &&
      epoch === runEpoch &&
      !sweepSignal.aborted &&
      !closeController.signal.aborted &&
      isEligibleToReap(contents, tab, at ?? clock(), ttl)

    if (!canClose()) return false
    const promise = options
      .close(contents, tab, closeController.signal, canClose)
      .catch(() => false)

    pendingCloses.set(contents, { controller: closeController, promise })
    try {
      const didClose = await promise

      if (didClose) {
        activity.delete(contents)
        inFlight.delete(contents)
      }

      return didClose
    } finally {
      if (pendingCloses.get(contents)?.controller === closeController) {
        pendingCloses.delete(contents)
      }
    }
  }

  async function sweep(at?: number): Promise<number> {
    if (sweeping || stopped) return 0
    const ttl = getTtlMs()

    if (ttl <= 0) return 0
    sweeping = true
    const runEpoch = epoch
    const sweepController = new AbortController()

    activeSweepController = sweepController
    let closed = 0

    try {
      const snapshot = [...options.entries()]

      for (const [contents, tab] of snapshot) {
        if (epoch !== runEpoch || sweepController.signal.aborted) break
        if (
          await closeOne({ contents, tab, runEpoch, sweepSignal: sweepController.signal, at, ttl })
        )
          closed += 1
      }
    } finally {
      if (activeSweepController === sweepController) activeSweepController = null
      sweeping = false
      if (activity.size === 0) clearTimer()
    }

    return closed
  }

  return {
    touch,
    forget,
    hasPendingClose,
    cancelPendingClose,
    awaitPendingClose,
    beginActivity,
    withActivity,
    isInFlight,
    lastActivityOf: (contents) => activity.get(contents),
    sweep,
    start,
    resume: start,
    stop,
    isRunning: () => timer !== null,
    isStopped: () => stopped,
  }
}
