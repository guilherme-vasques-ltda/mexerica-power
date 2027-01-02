import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mock, test } from 'node:test'

import { createBarRoom } from './bar-room.ts'

import type { BrowserWindow, Rectangle } from 'electron'

/** The pointer stays where it is for long enough. */
const stay = () => mock.timers.tick(100)

function rig() {
  mock.timers.reset()
  mock.timers.enable({ apis: ['setTimeout'] })
  const state = { cursor: { x: 0, y: 0 }, closed: false, gone: false }
  const passes: boolean[] = []
  const win = Object.assign(new EventEmitter(), {
    bounds: { x: 500, y: 44, width: 400, height: 54 } as Rectangle,
    webContents: new EventEmitter(),
    getBounds: () => {
      if (state.gone) throw new TypeError('Object has been destroyed')

      return win.bounds
    },
    isDestroyed: () => state.gone,
    setIgnoreMouseEvents: (ignore: boolean, { forward }: { forward: boolean }) => {
      assert.equal(forward, true, 'it still hears of the pointer, or it would never take it back')
      passes.push(ignore)
    },
  })
  const room = createBarRoom(
    win as unknown as BrowserWindow,
    () => state.cursor,
    () => state.closed,
  )
  const mouse = (type: string, x: number, y = 18, modifiers: string[] = []) => {
    state.cursor = { x: win.bounds.x + x, y: win.bounds.y + y }
    win.webContents.emit('before-mouse-event', {}, { type, x, y, modifiers })
  }

  return { win, room, state, mouse, passes, now: () => passes.at(-1) }
}

test('the window keeps its width, and grows only for something wider', () => {
  const { room } = rig()

  for (const width of [123, 195, 349])
    assert.deepEqual(room.around({ width, height: 36 }), { width: 400, height: 54 })
  assert.deepEqual(room.around({ width: 480, height: 200 }), { width: 516, height: 218 })
})

test('a click beside the pill is for the app below, and a click on it is for the pill', () => {
  const { room, mouse, now } = rig()

  room.around({ width: 200, height: 36 })
  assert.deepEqual(room.seen(), { x: 600, y: 44, width: 200, height: 36 })
  for (const [x, y, passes] of [
    [20, 18, true],
    [99, 18, true],
    [100, 18, false],
    [299, 35, false],
    [300, 18, true],
    [200, 36, true],
    [200, 0, false],
  ] as const) {
    mouse('mouseMove', x, y)
    stay()
    assert.equal(now(), passes, `${x}, ${y}`)
  }
})

test('a card that opens under a still pointer takes the click, and what closes gives it back', () => {
  const { room, mouse, now } = rig()

  room.around({ width: 200, height: 36 })
  mouse('mouseMove', 200, 50)
  stay()
  assert.equal(now(), true)
  room.around({ width: 344, height: 160 })
  room.changed()
  assert.equal(now(), false)
  room.around({ width: 200, height: 36 })
  room.changed()
  stay()
  assert.equal(now(), true)
})

test('a drag that goes ahead of the window is heard to its end', () => {
  const { win, room, mouse, now } = rig()

  room.around({ width: 200, height: 36 })
  mouse('mouseMove', 200)
  mouse('mouseDown', 200, 18, ['leftbuttondown'])
  mouse('mouseMove', 380, 18, ['leftbuttondown'])
  room.changed()
  stay()
  assert.equal(now(), false)
  mouse('mouseUp', 380)
  stay()
  assert.equal(now(), true)
  mouse('mouseMove', 200)
  mouse('mouseMove', 200, 18, ['leftbuttondown'])
  win.emit('hide')
  win.bounds = { ...win.bounds, x: 320 }
  room.changed()
  stay()
  assert.equal(now(), true, 'a hidden window forgets the press')
})

test('before its size is known no click is for it', () => {
  const { room, state, mouse, now } = rig()

  state.closed = true
  mouse('mouseMove', 200)
  assert.equal(now(), true)
  state.closed = false
  room.changed()
  assert.equal(now(), false)
})

test('the button coming up after Stop closed the window breaks nothing', () => {
  const { win, state, mouse, passes } = rig()

  mouse('mouseDown', 200, 18, ['leftbuttondown'])
  const before = passes.length

  state.gone = true
  win.webContents.emit('before-mouse-event', {}, { type: 'mouseUp', x: 200, y: 18, modifiers: [] })
  assert.equal(passes.length, before)
})

test('the pointer on its way to Stop, or taken away by a step, never makes its press wait', () => {
  const { room, state, mouse, passes, now } = rig()

  room.around({ width: 200, height: 36 })
  mouse('mouseMove', 390)
  mock.timers.tick(60)
  mouse('mouseMove', 290)
  stay()
  assert.ok(!passes.includes(true), 'it only crossed the empty part')
  state.cursor = { x: 700, y: 400 }
  room.changed()
  stay()
  assert.equal(now(), false, 'away from the window nothing but the bar can be pressed')
})
