import assert from 'node:assert/strict'
import test from 'node:test'

import { pageAddress } from '../chrome-extension/mexerica/page-address.ts'

function event<A extends unknown[]>() {
  let listener: ((...args: A) => void) | undefined

  return {
    addListener(next: (...args: A) => void) {
      listener = next
    },
    fire: (...args: A) => listener?.(...args),
  }
}

function fixture() {
  const window = { id: 1, incognito: false, focused: true }
  const tab = { id: 2, windowId: 1, incognito: false, active: true, status: 'complete' }
  const frame = {
    documentId: 'original',
    documentLifecycle: 'active',
    frameId: 0,
    parentFrameId: -1,
    tabId: 2,
    url: 'https://example.test/page',
  }
  const windows = {
    getLastFocused: async () => window,
    onFocusChanged: event<[number]>(),
  }
  const tabs = {
    query: async () => [tab],
    onActivated: event<[{ tabId: number; windowId: number }]>(),
    onDetached: event<[number]>(),
    onRemoved: event<[number]>(),
    onReplaced: event<[number, number]>(),
  }
  const webNavigation = {
    getAllFrames: async () => [frame],
    onBeforeNavigate: event<[typeof frame]>(),
    onCommitted: event<[typeof frame]>(),
    onHistoryStateUpdated: event<[typeof frame]>(),
    onReferenceFragmentUpdated: event<[typeof frame]>(),
  }
  const start = pageAddress({ windows, tabs, webNavigation } as Parameters<typeof pageAddress>[0])

  return { start, windows, window, tabs, tab, webNavigation, frame }
}

test('a foreground ordinary Chrome document must still be the same after each proof', async () => {
  const { start, frame } = fixture()
  const lease = await start()

  assert.ok(lease)
  assert.deepEqual(lease.address, {
    windowId: 1,
    tabId: 2,
    documentId: 'original',
    origin: 'https://example.test',
  })
  assert.equal(await lease.verify(), true)
  frame.documentId = 'replacement'
  assert.equal(await lease.verify(), false)
  frame.documentId = 'original'
  assert.equal(await lease.verify(), false)
})

test('private, unfocused, inactive and loading tabs cannot be admitted', async () => {
  for (const changed of [
    ({ window }: ReturnType<typeof fixture>) => Object.assign(window, { incognito: true }),
    ({ window }: ReturnType<typeof fixture>) => Object.assign(window, { focused: false }),
    ({ tab }: ReturnType<typeof fixture>) => Object.assign(tab, { active: false }),
    ({ tab }: ReturnType<typeof fixture>) => Object.assign(tab, { status: 'loading' }),
    ({ frame }: ReturnType<typeof fixture>) =>
      Object.assign(frame, { documentLifecycle: 'prerender' }),
  ]) {
    const f = fixture()

    changed(f)
    assert.equal(await f.start(), null)
  }
})

test('switching away and back, dragging, and same-document navigation revoke the proof', async () => {
  for (const transition of [
    (f: ReturnType<typeof fixture>) => f.windows.onFocusChanged.fire(-1),
    (f: ReturnType<typeof fixture>) => f.tabs.onActivated.fire({ tabId: 9, windowId: 1 }),
    (f: ReturnType<typeof fixture>) => f.tabs.onDetached.fire(2),
    (f: ReturnType<typeof fixture>) => f.webNavigation.onHistoryStateUpdated.fire(f.frame),
  ]) {
    const f = fixture()
    const lease = await f.start()

    assert.ok(lease)
    f.webNavigation.onCommitted.fire({ ...f.frame, tabId: 9 })
    assert.equal(lease.current(), true)
    transition(f)
    assert.equal(lease.current(), false)
    assert.equal(await lease.verify(), false)
  }
})
