// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'

import { useFollowOnResize } from './useFollowOnResize'

// Run with: cd apps/desktop && bun test src/mexerica/chat/useFollowOnResize.test.tsx

const dom = new Window()
let resized = () => {}
let watched: unknown

class Sizes {
  constructor(callback: () => void) {
    resized = callback
  }
  observe(node: unknown) {
    watched = node
  }
  disconnect() {
    watched = undefined
  }
}

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  ResizeObserver: Sizes,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

test('a resized transcript stays at its end, except for a reader up in the history', async () => {
  const scroller = { scrollTop: 100, scrollHeight: 900 } as HTMLElement
  const following = { current: true }
  const locked = { current: false }
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  const ref = { current: scroller }

  function Transcript() {
    useFollowOnResize(ref, following, locked)

    return null
  }

  await act(() => root.render(createElement(Transcript)))
  assert.equal(watched, scroller)
  resized()
  assert.equal(scroller.scrollTop, 900)

  scroller.scrollTop = 100
  locked.current = true
  resized()
  assert.equal(scroller.scrollTop, 100)

  locked.current = false
  following.current = false
  resized()
  assert.equal(scroller.scrollTop, 100)

  await act(() => root.unmount())
  assert.equal(watched, undefined)
})
