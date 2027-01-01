import assert from 'node:assert/strict'
import { test } from 'node:test'

import { attachSidebarSwipe } from './sidebar-swipe-controller.ts'

test('right to left, the track moves right to show the next page and the gesture is mirrored', (context) => {
  const globals: Record<string, unknown> = {
    window: { matchMedia: () => ({ matches: true }) },
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      callback(0)

      return 1
    },
    cancelAnimationFrame: () => undefined,
    ResizeObserver: class {
      observe = () => undefined
      disconnect = () => undefined
    },
  }
  const before = Object.keys(globals).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(globals))
    Object.defineProperty(globalThis, key, { value, configurable: true })
  const viewport = Object.assign(new EventTarget(), { clientWidth: 366 })
  const layer = { style: { transform: '' } }
  const changes: number[] = []
  const controller = attachSidebarSwipe(
    viewport as HTMLDivElement,
    layer as HTMLDivElement,
    1,
    (page) => changes.push(page),
    { rtl: true },
  )

  context.after(() => {
    controller.destroy()
    for (const [key, descriptor] of before) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  })
  const wheel = (deltaX: number) =>
    viewport.dispatchEvent(
      Object.assign(new Event('wheel', { cancelable: true }), {
        deltaX,
        deltaY: 0,
        deltaMode: 0,
        ctrlKey: false,
      }),
    )
  const touch = (type: string, clientX: number) =>
    viewport.dispatchEvent(
      Object.assign(new Event(type, { cancelable: true }), { touches: [{ clientX, clientY: 0 }] }),
    )

  assert.equal(layer.style.transform, 'translate3d(366px,0,0)', 'the second page is on screen')
  controller.nativePhase('begin')
  wheel(-200)
  assert.equal(layer.style.transform, 'translate3d(566px,0,0)', 'the track follows the fingers')
  controller.nativePhase('end')
  assert.deepEqual(changes, [2])
  assert.equal(layer.style.transform, 'translate3d(732px,0,0)')

  touch('touchstart', 300)
  touch('touchmove', 100)
  assert.equal(layer.style.transform, 'translate3d(532px,0,0)')
  touch('touchend', 100)
  assert.deepEqual(changes, [2, 1])
  controller.go(0)
  assert.equal(layer.style.transform, 'translate3d(0px,0,0)')
})
