import assert from 'node:assert/strict'
import test from 'node:test'

import { boxBetween, boxFromKey, isArea, toRegion } from './region.ts'

const screen = { width: 1000, height: 500 }

test('a drag in any direction frames the same area, kept on the screen', () => {
  const box = { x: 100, y: 50, width: 200, height: 100 }

  assert.deepEqual(boxBetween({ x: 100, y: 50 }, { x: 300, y: 150 }, screen), box)
  assert.deepEqual(boxBetween({ x: 300, y: 150 }, { x: 100, y: 50 }, screen), box)
  assert.deepEqual(boxBetween({ x: 900, y: 400 }, { x: 2000, y: -5 }, screen), {
    x: 900,
    y: 0,
    width: 100,
    height: 400,
  })
  assert.deepEqual(toRegion(box, screen), { x: 0.1, y: 0.1, width: 0.2, height: 0.2 })
})

test('a stray click frames nothing', () => {
  assert.equal(isArea(boxBetween({ x: 10, y: 10 }, { x: 12, y: 200 }, screen)), false)
  assert.equal(isArea(null), false)
})

test('the arrow keys frame, move and resize without leaving the screen', () => {
  const first = boxFromKey(null, 'ArrowRight', false, screen)

  assert.deepEqual(first, { x: 250, y: 125, width: 500, height: 250 })
  assert.equal(boxFromKey(first, 'ArrowRight', false, screen).x, 266)
  assert.equal(boxFromKey(first, 'ArrowUp', true, screen).height, 234)
  let box = first

  for (let i = 0; i < 100; i += 1) box = boxFromKey(box, 'ArrowRight', false, screen)
  assert.equal(box.x + box.width, screen.width)
  for (let i = 0; i < 100; i += 1) box = boxFromKey(box, 'ArrowLeft', true, screen)
  assert.equal(isArea(box), true)
})
