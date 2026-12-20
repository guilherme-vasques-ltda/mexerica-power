import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'

import {
  ancestorsOf,
  createBrowserIdleReaper,
  DEFAULT_IDLE_TTL_MS,
  descendantsOf,
  isIdle,
  isTrackedTabAwaited,
  isTrackedTabOnScreen,
  resolveIdleTtlMs,
  stopOnWillQuit,
} from './browser-idle-reaper.ts'

import type { IdleCloseLease, TrackedTabLike } from './browser-idle-reaper.ts'

type FakeContents = { id: number }
type FakeTab = TrackedTabLike<FakeContents>

function deferred<T = void>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })

  return { promise, resolve }
}

function makeTab(options: {
  dockTab?: string
  opener?: FakeContents
  visible?: boolean
  destroyed?: boolean
}): FakeTab {
  return {
    dockTab: options.dockTab,
    opener: options.opener,
    window: {
      isDestroyed: () => options.destroyed ?? false,
      isVisible: () => options.visible ?? false,
    },
  }
}

test('resolveIdleTtlMs defaults to 15 minutes, accepts custom ms, and supports disabling', () => {
  assert.equal(DEFAULT_IDLE_TTL_MS, 15 * 60_000)
  assert.equal(resolveIdleTtlMs(undefined), DEFAULT_IDLE_TTL_MS)
  assert.equal(resolveIdleTtlMs(''), DEFAULT_IDLE_TTL_MS)
  assert.equal(resolveIdleTtlMs('30000'), 30_000)
  assert.equal(resolveIdleTtlMs('1500.8'), 1500)
  for (const disabled of ['0', 'false', 'off', 'NO', ' disabled ']) {
    assert.equal(resolveIdleTtlMs(disabled), 0, disabled)
  }
  for (const invalid of ['-100', 'NaN', 'abc', 'Infinity']) {
    assert.equal(resolveIdleTtlMs(invalid), DEFAULT_IDLE_TTL_MS, invalid)
  }
})

test('isIdle checks TTL and protects onScreen, awaited, busy, and disabled tabs', () => {
  assert.equal(isIdle({ lastActivityAt: 1000 }, 1000 + 899_999, 900_000), false)
  assert.equal(isIdle({ lastActivityAt: 1000 }, 1000 + 900_000, 900_000), true)
  assert.equal(isIdle({ lastActivityAt: 1000, onScreen: true }, 1000 + 999_999, 900_000), false)
  assert.equal(isIdle({ lastActivityAt: 1000, awaited: true }, 1000 + 999_999, 900_000), false)
  assert.equal(isIdle({ lastActivityAt: 1000, busy: true }, 1000 + 999_999, 900_000), false)
  assert.equal(isIdle({ lastActivityAt: 1000 }, 1000 + 999_999, 0), false)
})

test('isTrackedTabOnScreen, isTrackedTabAwaited, ancestorsOf, and descendantsOf cover popup trees', () => {
  const dockContents: FakeContents = { id: 1 }
  const popupContents: FakeContents = { id: 2 }
  const nestedContents: FakeContents = { id: 3 }
  const visiblePopupContents: FakeContents = { id: 4 }
  const dockTab = makeTab({ dockTab: 'dock-1' })
  const popupTab = makeTab({ opener: dockContents, visible: false })
  const nestedTab = makeTab({ opener: popupContents, visible: false })
  const visiblePopupTab = makeTab({ opener: dockContents, visible: true })
  const tabs = new Map<FakeContents, FakeTab>([
    [dockContents, dockTab],
    [popupContents, popupTab],
    [nestedContents, nestedTab],
    [visiblePopupContents, visiblePopupTab],
  ])
  const onScreen = new Set<string>()
  const awaited = new Map<string, boolean>()

  assert.deepEqual(
    descendantsOf(tabs, dockContents).map(([c]) => c.id),
    [2, 4, 3],
  )
  assert.deepEqual(
    ancestorsOf(tabs, nestedContents).map((c) => c.id),
    [2, 1],
  )
  assert.equal(isTrackedTabOnScreen(tabs, onScreen, dockTab), false)
  assert.equal(isTrackedTabOnScreen(tabs, onScreen, visiblePopupTab), true)

  onScreen.add('dock-1')
  assert.equal(isTrackedTabOnScreen(tabs, onScreen, nestedTab), true)
  onScreen.delete('dock-1')

  awaited.set('dock-1', true)
  assert.equal(isTrackedTabAwaited(tabs, awaited, nestedTab), true)
})

test('createBrowserIdleReaper protects tabs with in-flight work and refreshes activity on completion', async () => {
  let now = 1_000
  const tabs = new Map<FakeContents, FakeTab>()
  const closed: number[] = []
  const tab1: FakeContents = { id: 21 }
  const reaper = createBrowserIdleReaper<FakeContents, FakeTab>({
    entries: () => tabs.entries(),
    isOnScreen: () => false,
    isAwaited: () => false,
    close: (contents) => {
      closed.push(contents.id)
      tabs.delete(contents)

      return Promise.resolve(true)
    },
    ttlMs: () => 5_000,
    intervalMs: 60_000,
    now: () => now,
  })

  try {
    tabs.set(tab1, makeTab({ dockTab: 'd21' }))
    reaper.touch(tab1)
    const workGate = deferred()
    const work = reaper.withActivity(tab1, () => workGate.promise)

    assert.equal(reaper.isInFlight(tab1), true)
    now += 20_000
    assert.equal(await reaper.sweep(), 0)
    assert.deepEqual(closed, [])

    workGate.resolve()
    await work
    assert.equal(reaper.isInFlight(tab1), false)
    assert.equal(reaper.lastActivityOf(tab1), 21_000)

    now += 4_999
    assert.equal(await reaper.sweep(), 0)
    now += 1
    assert.equal(await reaper.sweep(), 1)
    assert.deepEqual(closed, [21])
  } finally {
    reaper.stop()
  }
})

test('createBrowserIdleReaper aborts pending opener close when a new child popup opens mid-close (MEP-909)', async () => {
  let now = 1_000
  const tabs = new Map<FakeContents, FakeTab>()
  const opener: FakeContents = { id: 31 }
  const popup: FakeContents = { id: 32 }
  let openerLease: IdleCloseLease | undefined
  const closeGate = deferred()
  const reaper = createBrowserIdleReaper<FakeContents, FakeTab>({
    entries: () => tabs.entries(),
    isOnScreen: (_c, tab) => isTrackedTabOnScreen(tabs, new Set(), tab),
    isAwaited: () => false,
    ancestors: (contents) => ancestorsOf(tabs, contents),
    descendants: (contents) => descendantsOf(tabs, contents),
    close: async (contents, _tab, lease) => {
      if (contents === opener) {
        openerLease = lease
        await closeGate.promise
        if (!lease.commit()) return false
      }
      tabs.delete(contents)

      return true
    },
    ttlMs: () => 10_000,
    intervalMs: 60_000,
    now: () => now,
  })

  try {
    tabs.set(opener, makeTab({ dockTab: 'd31' }))
    reaper.touch(opener)
    now += 20_000

    const pendingSweep = reaper.sweep()

    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(openerLease?.signal.aborted, false)

    // Popup opens on opener while opener's close is pending: must immediately revoke opener's lease.
    tabs.set(popup, makeTab({ opener, visible: true }))
    reaper.touch(popup)
    assert.equal(openerLease?.signal.aborted, true)
    assert.equal(openerLease?.canClose(), false)
    assert.equal(openerLease?.commit(), false)

    closeGate.resolve()
    assert.equal(await pendingSweep, 0)
    assert.equal(tabs.has(opener), true)
    assert.equal(tabs.has(popup), true)
  } finally {
    reaper.stop()
  }
})

test('stop() stays paused through touch() and finishing in-flight release() until explicit resume() (MEP-909)', async () => {
  let now = 1_000
  const tabs = new Map<FakeContents, FakeTab>()
  const c1: FakeContents = { id: 41 }
  let closeLease: IdleCloseLease | undefined
  const closeGate = deferred()
  const reaper = createBrowserIdleReaper<FakeContents, FakeTab>({
    entries: () => tabs.entries(),
    isOnScreen: () => false,
    isAwaited: () => false,
    close: async (_contents, _tab, lease) => {
      closeLease = lease
      await closeGate.promise

      return lease.commit()
    },
    ttlMs: () => 5_000,
    intervalMs: 60_000,
    now: () => now,
  })

  try {
    tabs.set(c1, makeTab({ dockTab: 'd41' }))
    reaper.touch(c1)
    assert.equal(reaper.isRunning(), true)

    // Start an idle sweep, then stop() while close is in flight: lease is revoked and commit() refuses.
    now += 10_000
    const pendingSweep = reaper.sweep()

    await new Promise((resolve) => setImmediate(resolve))
    reaper.stop()
    assert.equal(reaper.isStopped(), true)
    assert.equal(reaper.isRunning(), false)
    assert.equal(closeLease?.signal.aborted, true)
    assert.equal(closeLease?.canClose(), false)
    assert.equal(closeLease?.commit(), false)
    closeGate.resolve()
    assert.equal(await pendingSweep, 0)

    // Neither touch() nor an in-flight activity finishing after stop() may rearm the timer.
    const releaseEval = reaper.beginActivity(c1)

    reaper.touch(c1)
    releaseEval()
    assert.equal(reaper.isRunning(), false)
    assert.equal(reaper.isStopped(), true)
    assert.equal(await reaper.sweep(now + 20_000), 0)

    // Explicit resume() re-enables the reaper and rearms the timer.
    reaper.resume()
    assert.equal(reaper.isStopped(), false)
    assert.equal(reaper.isRunning(), true)
  } finally {
    reaper.stop()
  }
})

test('committed lease cannot be revoked and awaitPendingClose waits until it settles (MEP-909)', async () => {
  let now = 1_000
  const tabs = new Map<FakeContents, FakeTab>()
  const c1: FakeContents = { id: 51 }
  let activeLease: IdleCloseLease | undefined
  const finishCommitted = deferred()
  const reaper = createBrowserIdleReaper<FakeContents, FakeTab>({
    entries: () => tabs.entries(),
    isOnScreen: () => false,
    isAwaited: () => false,
    close: async (contents, _tab, lease) => {
      activeLease = lease
      assert.equal(lease.commit(), true)
      // Duplicate commit is rejected (one-shot).
      assert.equal(lease.commit(), false)
      await finishCommitted.promise
      tabs.delete(contents)

      return true
    },
    ttlMs: () => 5_000,
    intervalMs: 60_000,
    now: () => now,
  })

  try {
    tabs.set(c1, makeTab({ dockTab: 'd51' }))
    reaper.touch(c1)
    now += 10_000

    const pendingSweep = reaper.sweep()

    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(activeLease?.isCommitted(), true)
    assert.equal(activeLease?.revoke(), false)

    let waiterReleased = false
    const waiter = reaper.awaitPendingClose(c1).then(() => {
      waiterReleased = true
    })

    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(waiterReleased, false)

    finishCommitted.resolve()
    await waiter
    assert.equal(waiterReleased, true)
    assert.equal(await pendingSweep, 1)
  } finally {
    reaper.stop()
  }
})

test('a hung close on one tab never blocks sweeping another idle tab in parallel or in a later sweep (MEP-909)', async () => {
  let now = 1_000
  const tabs = new Map<FakeContents, FakeTab>()
  const hungTab: FakeContents = { id: 61 }
  const otherTab: FakeContents = { id: 62 }
  const laterTab: FakeContents = { id: 63 }
  const closed: number[] = []
  const hungGate = deferred()
  const reaper = createBrowserIdleReaper<FakeContents, FakeTab>({
    entries: () => tabs.entries(),
    isOnScreen: () => false,
    isAwaited: () => false,
    close: async (contents, _tab, lease) => {
      if (contents === hungTab) {
        assert.equal(lease.commit(), true)
        await hungGate.promise

        return false
      }
      closed.push(contents.id)
      tabs.delete(contents)

      return true
    },
    ttlMs: () => 5_000,
    intervalMs: 60_000,
    now: () => now,
  })

  try {
    tabs.set(hungTab, makeTab({ dockTab: 'd61' }))
    tabs.set(otherTab, makeTab({ dockTab: 'd62' }))
    reaper.touch(hungTab)
    reaper.touch(otherTab)
    now += 10_000

    // First sweep hangs on hungTab, yet otherTab closes immediately without waiting for hungTab.
    const firstSweep = reaper.sweep()

    await new Promise((resolve) => setImmediate(resolve))
    assert.deepEqual(closed, [62])

    // While hungTab is STILL stuck, a new tab becomes idle and a second sweep closes it cleanly.
    tabs.set(laterTab, makeTab({ dockTab: 'd63' }))
    reaper.touch(laterTab, now - 10_000)
    assert.equal(await reaper.sweep(), 1)
    assert.deepEqual(closed, [62, 63])

    hungGate.resolve()
    assert.equal(await firstSweep, 1)
  } finally {
    reaper.stop()
  }
})

test('createBrowserIdleReaper periodic sweep runs on interval and continues if one close fails', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000 })
  const tabs = new Map<FakeContents, FakeTab>()
  const closed: number[] = []
  const c1: FakeContents = { id: 11 }
  const c2: FakeContents = { id: 12 }
  const reaper = createBrowserIdleReaper<FakeContents, FakeTab>({
    entries: () => tabs.entries(),
    isOnScreen: () => false,
    isAwaited: () => false,
    close: (contents) => {
      if (contents.id === 11) return Promise.reject(new Error('renderer gone'))
      closed.push(contents.id)
      tabs.delete(contents)

      return Promise.resolve(true)
    },
    ttlMs: () => 5_000,
    intervalMs: 2_000,
  })

  try {
    tabs.set(c1, makeTab({ dockTab: 'd11' }))
    tabs.set(c2, makeTab({ dockTab: 'd12' }))
    reaper.touch(c1)
    reaper.touch(c2)

    t.mock.timers.tick(6_000)
    await new Promise((resolve) => setImmediate(resolve))
    assert.deepEqual(closed, [12])
    assert.equal(tabs.has(c1), true)
    assert.equal(tabs.has(c2), false)
  } finally {
    reaper.stop()
  }
  assert.equal(reaper.isRunning(), false)
})

test('stopOnWillQuit ignores cancelled before-quit, fires on will-quit, and stays registered', () => {
  const emitter = new EventEmitter()
  let calls = 0
  const unsub = stopOnWillQuit(emitter, () => {
    calls += 1
  })

  emitter.emit('before-quit')
  assert.equal(calls, 0)
  emitter.emit('will-quit')
  emitter.emit('will-quit')
  assert.equal(calls, 2)
  unsub()
  emitter.emit('will-quit')
  assert.equal(calls, 2)

  stopOnWillQuit({}, () => {
    calls += 100
  })
  assert.equal(calls, 2)
})
