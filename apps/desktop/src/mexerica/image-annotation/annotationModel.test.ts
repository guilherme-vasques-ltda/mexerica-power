// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { hitTestMark } from './annotationHistory.ts'
import {
  arrowGeometry,
  clearMarks,
  displayToNatural,
  EMPTY_HISTORY,
  findHitMarkIndex,
  positionTextLabel,
  pushMarks,
  strokeBounds,
  strokePath,
  undoMarks,
} from './annotationModel.ts'
import { createObjectUrlTracker } from './objectUrlTracker.ts'
import { rgbChannelsToCss } from './palette.ts'

import type { ArrowMark, DrawnStroke } from './annotationModel.ts'

test('displayToNatural scales accurately across resize and DPR', () => {
  const mapped = displayToNatural(
    150,
    250,
    { x: 50, y: 50, width: 400, height: 200 },
    { width: 1600, height: 800 },
  )

  assert.equal(mapped.x, 400)
  assert.equal(mapped.y, 800)
  assert.equal(mapped.scaleX, 4)
  assert.equal(mapped.scaleY, 4)
  assert.equal(mapped.scale, 4)

  const clamped = displayToNatural(
    -100,
    9999,
    { x: 0, y: 0, width: 200, height: 100 },
    { width: 800, height: 400 },
  )

  assert.equal(clamped.x, 0)
  assert.equal(clamped.y, 400)
})

test('strokePath and strokeBounds handle single, pair, and smoothed multi-point strokes', () => {
  assert.equal(strokePath([]), '')
  assert.equal(strokePath([{ x: 10, y: 20 }]), 'M 10 20 L 10 20')
  assert.equal(
    strokePath([
      { x: 10, y: 20 },
      { x: 30, y: 40 },
    ]),
    'M 10 20 L 30 40',
  )
  const smooth = strokePath([
    { x: 0, y: 0 },
    { x: 10, y: 20 },
    { x: 30, y: 20 },
  ])

  assert.ok(smooth.includes('Q 10 20'))
  assert.deepEqual(
    strokeBounds(
      [
        { x: 10, y: 20 },
        { x: 50, y: 60 },
      ],
      8,
    ),
    { x: 4, y: 14, width: 52, height: 52 },
  )
})

test('arrowGeometry rejects tiny drags and clips to image bounds', () => {
  const image = { width: 400, height: 300 }

  assert.equal(arrowGeometry({ x: 10, y: 10 }, { x: 12, y: 11 }, 6, image), null)
  const path = arrowGeometry({ x: 100, y: 100 }, { x: 500, y: 100 }, 6, image)?.path

  assert.ok(path?.includes('L 400 100'))
  const bounds = arrowGeometry({ x: 100, y: 100 }, { x: 200, y: 150 }, 6, image)?.bounds

  assert.ok(bounds && bounds.width > 100 && bounds.height > 50)
})

test('positionTextLabel clamps inside image bounds and ignores blank input', () => {
  const image = { width: 300, height: 200 }

  assert.equal(
    positionTextLabel({
      anchor: { x: 10, y: 10 },
      text: '   ',
      size: 20,
      color: 'rgb(245, 138, 31)',
      outline: 'rgb(255, 255, 255)',
      naturalSize: image,
      id: 1,
    }),
    null,
  )

  const label = positionTextLabel({
    anchor: { x: 295, y: 195 },
    text: 'Look here',
    size: 20,
    color: 'rgb(245, 138, 31)',
    outline: 'rgb(255, 255, 255)',
    naturalSize: image,
    id: 2,
  })

  assert.ok(label)
  assert.ok(label.bounds.x >= 0)
  assert.ok(label.bounds.y >= 0)
  assert.ok(label.bounds.x + label.bounds.width <= image.width + 0.01)
  assert.ok(label.bounds.y + label.bounds.height <= image.height + 0.01)
})

test('hitTestMark and findHitMarkIndex detect draw, arrow, and text marks', () => {
  const draw: DrawnStroke = {
    id: 1,
    kind: 'draw',
    color: 'rgb(245, 138, 31)',
    width: 6,
    path: 'M 0 0 L 100 0',
    points: [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ],
    bounds: { x: -5, y: -5, width: 110, height: 10 },
  }
  const arrow: ArrowMark = {
    id: 2,
    kind: 'arrow',
    color: 'rgb(245, 138, 31)',
    width: 6,
    path: 'M 50 50 L 150 50',
    from: { x: 50, y: 50 },
    to: { x: 150, y: 50 },
    bounds: { x: 45, y: 40, width: 110, height: 20 },
  }
  const text = positionTextLabel({
    anchor: { x: 10, y: 80 },
    text: 'Bug',
    size: 20,
    color: 'rgb(245, 138, 31)',
    outline: 'rgb(255, 255, 255)',
    naturalSize: { width: 300, height: 200 },
    id: 3,
  })!

  assert.equal(hitTestMark(draw, { x: 50, y: 4 }, 8), true)
  assert.equal(hitTestMark(draw, { x: 50, y: 40 }, 8), false)
  assert.equal(hitTestMark(arrow, { x: 100, y: 52 }, 8), true)
  assert.equal(hitTestMark(arrow, { x: 100, y: 120 }, 8), false)
  assert.equal(hitTestMark(text, { x: text.x + 2, y: text.y - 2 }, 4), true)
  assert.equal(findHitMarkIndex([draw, arrow, text], { x: 100, y: 50 }), 1)
  assert.equal(findHitMarkIndex([draw, arrow, text], { x: 250, y: 180 }), -1)
})

test('history helpers support push, undo, and clear', () => {
  const m1: DrawnStroke = {
    id: 1,
    kind: 'draw',
    color: 'rgb(245, 138, 31)',
    width: 4,
    path: 'M 0 0 L 10 10',
    points: [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
    ],
    bounds: { x: -4, y: -4, width: 18, height: 18 },
  }
  const s1 = pushMarks(EMPTY_HISTORY, [m1])

  assert.equal(s1.marks.length, 1)
  assert.equal(s1.past.length, 1)

  const cleared = clearMarks(s1)

  assert.equal(cleared.marks.length, 0)
  assert.equal(cleared.past.length, 2)

  const undoneClear = undoMarks(cleared)

  assert.equal(undoneClear.marks.length, 1)

  const undoneAll = undoMarks(undoneClear)

  assert.equal(undoneAll.marks.length, 0)
  assert.equal(undoMarks(undoneAll), undoneAll)
})

test('rgbChannelsToCss converts comma and space RGB channel strings', () => {
  assert.equal(rgbChannelsToCss('245, 138, 31'), 'rgb(245, 138, 31)')
  assert.equal(rgbChannelsToCss('245 138 31'), 'rgb(245, 138, 31)')
  assert.equal(rgbChannelsToCss('rgb(1, 2, 3)'), 'rgb(1, 2, 3)')
  assert.equal(rgbChannelsToCss(''), '')
})

test('object URL tracker revokes replaced, removed, and all blob URLs', () => {
  const revoked: string[] = []
  const tracker = createObjectUrlTracker((url) => revoked.push(url))

  tracker.track('/a.png', 'blob:one')
  tracker.track('/b.png', 'data:image/png;base64,abc')
  tracker.track('/a.png', 'blob:two')
  assert.deepEqual(revoked, ['blob:one'])
  assert.deepEqual(tracker.keys(), ['/a.png'])

  tracker.revokeKey('/a.png')
  assert.deepEqual(revoked, ['blob:one', 'blob:two'])

  tracker.track('/c.png', 'blob:three')
  tracker.revokeAll()
  assert.deepEqual(revoked, ['blob:one', 'blob:two', 'blob:three'])
})

test('positionTextLabel accounts for wide CJK characters when clamping bounds', () => {
  const image = { width: 120, height: 100 }
  const label = positionTextLabel({
    anchor: { x: 100, y: 10 },
    text: '漢字テスト',
    size: 20,
    color: 'rgb(245, 138, 31)',
    outline: 'rgb(255, 255, 255)',
    naturalSize: image,
    id: 1,
  })

  assert.ok(label)
  assert.ok(label.x < 25, `expected CJK label pulled left, got x=${label.x}`)
  assert.ok(label.bounds.x + label.bounds.width <= image.width + 0.01)
})
