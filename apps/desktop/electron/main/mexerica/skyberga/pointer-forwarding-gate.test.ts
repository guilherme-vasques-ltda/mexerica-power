// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPointerForwardingGate } from './pointer-forwarding-gate.ts'

function fixture() {
  let cursor = { x: -300, y: 120 }
  let bounds = { x: 100, y: 100, width: 200, height: 100 }
  let next = 0
  let reads = 0
  const timers = new Map<number, { poll: () => void; delay: number }>()
  const forward: boolean[] = []
  const enters: { x: number; y: number }[] = []
  const gate = createPointerForwardingGate({
    cursor: () => {
      reads++

      return cursor
    },
    bounds: () => bounds,
    forward: (value) => forward.push(value),
    enter: (local) => enters.push(local),
    setTimer: (poll, delay) => {
      timers.set(++next, { poll, delay })

      return next
    },
    clearTimer: (id) => timers.delete(Number(id)),
  })

  return {
    gate,
    timers,
    forward,
    enters,
    reads: () => reads,
    delay: () => timers.values().next().value?.delay,
    move: (x: number, y: number) => {
      cursor = { x, y }
    },
    movePanel: (x: number) => {
      bounds = { ...bounds, x }
    },
    tick() {
      const current = timers.entries().next().value

      assert.ok(current)
      timers.delete(current[0])
      current[1].poll()
    },
  }
}

test('polling follows distance from the latest panel bounds and uses both inclusive distance thresholds', () => {
  const f = fixture()

  f.gate.update(false, true)
  f.gate.update(true, false)
  assert.equal(f.reads(), 0)
  f.gate.update(true, true)
  assert.equal(f.delay(), 250)
  f.move(-80, 120)
  f.tick()
  assert.equal(f.delay(), 120)
  f.move(40, 120)
  f.tick()
  assert.equal(f.delay(), 50)
  f.movePanel(221)
  f.tick()
  assert.equal(f.delay(), 250)
  assert.equal(f.timers.size, 1)
  assert.deepEqual(f.forward, [false])
})

test('entry uses a two DIP margin and two consecutive outside reads turn forwarding off', () => {
  const f = fixture()

  f.gate.update(true, true)
  f.move(98, 115)
  f.tick()
  assert.deepEqual(f.forward, [false, true])
  assert.deepEqual(f.enters, [{ x: 0, y: 15 }])
  f.tick()
  f.move(100, 116)
  f.tick()
  f.move(99, 116)
  f.tick()
  assert.deepEqual(f.forward, [false, true])
  f.tick()
  f.tick()
  assert.deepEqual(f.forward, [false, true, false])
  f.move(103, 116)
  f.tick()
  assert.deepEqual(f.enters.at(-1), { x: 3, y: 16 })
})

test('hide, leaving click-through and destroying cancel timers and disable forwarding', () => {
  const f = fixture()

  f.move(120, 110)
  for (const change of [
    () => f.gate.update(false, true),
    () => f.gate.update(true, false),
    () => f.gate.stop(),
  ]) {
    f.gate.update(true, true)
    f.gate.update(true, true)
    assert.equal(f.timers.size, 1)
    change()
    assert.equal(f.timers.size, 0)
    assert.equal(f.forward.at(-1), false)
  }
  assert.equal(f.reads(), 3)
})
