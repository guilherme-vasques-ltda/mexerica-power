import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'

import {
  createBrowserIdleReaper,
  DEFAULT_IDLE_TTL_MS,
  isIdle,
  isTrackedTabAwaited,
  isTrackedTabOnScreen,
  resolveIdleTtlMs,
  stopOnBeforeQuit,
} from './browser-idle-reaper.ts'

import type { TrackedTabLike } from './browser-idle-reaper.ts'

type FakeContents = { id: number }
type FakeTab = TrackedTabLike<FakeContents>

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

test('isIdle checks TTL and protects onScreen, awaited, and disabled tabs', () => {
  assert.equal(isIdle({ lastActivityAt: 1000 }, 1000 + 899_999, 900_000), false)
  assert.equal(isIdle({ lastActivityAt: 1000 }, 1000 + 900_000, 900_000), true)
  assert.equal(isIdle({ lastActivityAt: 1000, onScreen: true }, 1000 + 999_999, 900_000), false)
  assert.equal(isIdle({ lastActivityAt: 1000, awaited: true }, 1000 + 999_999, 900_000), false)
  assert.equal(isIdle({ lastActivityAt: 1000 }, 1000 + 999_999, 0), false)
})

test('isTrackedTabOnScreen and isTrackedTabAwaited cover dock tabs, visible popups, and opener chains', () => {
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

  assert.equal(isTrackedTabOnScreen(tabs, onScreen, dockTab), false)
  assert.equal(isTrackedTabOnScreen(tabs, onScreen, popupTab), false)
  assert.equal(isTrackedTabOnScreen(tabs, onScreen, nestedTab), false)
  assert.equal(isTrackedTabOnScreen(tabs, onScreen, visiblePopupTab), true)

  onScreen.add('dock-1')
  assert.equal(isTrackedTabOnScreen(tabs, onScreen, dockTab), true)
  assert.equal(isTrackedTabOnScreen(tabs, onScreen, popupTab), true)
  assert.equal(isTrackedTabOnScreen(tabs, onScreen, nestedTab), true)
  onScreen.delete('dock-1')

  assert.equal(isTrackedTabAwaited(tabs, awaited, nestedTab), false)
  awaited.set('dock-1', true)
  assert.equal(isTrackedTabAwaited(tabs, awaited, dockTab), true)
  assert.equal(isTrackedTabAwaited(tabs, awaited, popupTab), true)
  assert.equal(isTrackedTabAwaited(tabs, awaited, nestedTab), true)
})

test('createBrowserIdleReaper reaps idle tabs, respects protection, refreshes on touch, and stops cleanly', async () => {
  let now = 10_000
  const tabs = new Map<FakeContents, FakeTab>()
  const onScreen = new Set<string>()
  const awaited = new Map<string, boolean>()
  const closed: number[] = []
  const reaper = createBrowserIdleReaper<FakeContents, FakeTab>({
    entries: () => tabs.entries(),
    isOnScreen: (_c, tab) => isTrackedTabOnScreen(tabs, onScreen, tab),
    isAwaited: (_c, tab) => isTrackedTabAwaited(tabs, awaited, tab),
    close: (contents) => {
      closed.push(contents.id)
      tabs.delete(contents)

      return Promise.resolve()
    },
    ttlMs: () => 10_000,
    intervalMs: 60_000,
    now: () => now,
  })

  try {
    const idleContents: FakeContents = { id: 1 }
    const freshContents: FakeContents = { id: 2 }
    const screenContents: FakeContents = { id: 3 }
    const awaitedContents: FakeContents = { id: 4 }

    tabs.set(idleContents, makeTab({ dockTab: 'd1' }))
    tabs.set(freshContents, makeTab({ dockTab: 'd2' }))
    tabs.set(screenContents, makeTab({ dockTab: 'd3' }))
    tabs.set(awaitedContents, makeTab({ dockTab: 'd4' }))
    onScreen.add('d3')
    awaited.set('d4', true)
    for (const c of tabs.keys()) reaper.touch(c)
    assert.equal(reaper.isRunning(), true)

    now += 6_000
    reaper.touch(freshContents)
    assert.equal(reaper.lastActivityOf(freshContents), 16_000)

    now += 5_000
    const count = await reaper.sweep()

    assert.equal(count, 1)
    assert.deepEqual(closed, [1])
    assert.equal(tabs.has(idleContents), false)
    assert.equal(tabs.has(freshContents), true)
    assert.equal(tabs.has(screenContents), true)
    assert.equal(tabs.has(awaitedContents), true)

    reaper.forget(freshContents)
    reaper.forget(screenContents)
    reaper.forget(awaitedContents)
    assert.equal(reaper.isRunning(), false)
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

      return Promise.resolve()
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

test('stopOnBeforeQuit uses once when present, falls back to on, and tolerates minimal mocks', () => {
  const emitter = new EventEmitter()
  let calls = 0

  stopOnBeforeQuit(emitter, () => {
    calls += 1
  })
  emitter.emit('before-quit')
  emitter.emit('before-quit')
  assert.equal(calls, 1)

  let fallbackListener: (() => void) | undefined

  stopOnBeforeQuit(
    {
      on: (_event, listener) => {
        fallbackListener = listener
      },
    },
    () => {
      calls += 10
    },
  )
  fallbackListener?.()
  assert.equal(calls, 11)

  stopOnBeforeQuit({}, () => {
    calls += 100
  })
  assert.equal(calls, 11)
})
