// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { containedBox, mapPoint } from '../../../../shared/mexerica/mobile-simulator-geometry.ts'

test('containedBox removes the letterbox of a contained picture', () => {
  const tall = containedBox(300, 800, 1080, 2400)

  assert.equal(tall.left, 0)
  assert.equal(tall.width, 300)
  assert.equal(Math.round(tall.top), 67)
  assert.equal(Math.round(tall.height), 667)
  assert.deepEqual(containedBox(400, 600, 1080, 2400), {
    left: 65,
    top: 0,
    width: 270,
    height: 600,
  })
})

test('a tap on the edge of the letterboxed picture lands on the device edge', () => {
  const box = containedBox(400, 600, 1080, 2400)
  const point = mapPoint(0, 0, box.width, box.height, 1080, 2400, 'portrait')

  assert.deepEqual(point, { x: 0, y: 0 })
  assert.deepEqual(mapPoint(box.width, box.height, box.width, box.height, 1080, 2400, 'portrait'), {
    x: 1079,
    y: 2399,
  })
})
