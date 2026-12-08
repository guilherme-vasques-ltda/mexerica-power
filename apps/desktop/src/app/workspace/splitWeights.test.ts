// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  equalizeSplit,
  paneRects,
  removePane,
  resizeSplit,
  splitDividers,
  splitPane,
  swapPanes,
} from './splitLayout.ts'
import { validBranchWeights } from './splitWeights.ts'

import type { SplitLayout } from './splitLayout.ts'

test('splitDividers returns empty for a single pane and geometry for flat and nested splits', () => {
  assert.deepEqual(splitDividers({ id: 'a' }), [])

  const twoRow: SplitLayout = { direction: 'row', children: [{ id: 'a' }, { id: 'b' }] }
  const twoDivs = splitDividers(twoRow)

  assert.equal(twoDivs.length, 1)
  assert.deepEqual(twoDivs[0], {
    path: [],
    index: 0,
    direction: 'row',
    left: 50,
    top: 0,
    width: 0,
    height: 100,
    branchSpan: 100,
  })

  const threeRow: SplitLayout = {
    direction: 'row',
    children: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
  }

  assert.equal(splitDividers(threeRow).length, 2)

  const nested: SplitLayout = {
    direction: 'row',
    children: [{ id: 'a' }, { direction: 'column', children: [{ id: 'b' }, { id: 'c' }] }],
  }
  const nestedDivs = splitDividers(nested)

  assert.equal(nestedDivs.length, 2)
  assert.deepEqual(nestedDivs[0].path, [])
  assert.equal(nestedDivs[0].direction, 'row')
  assert.deepEqual(nestedDivs[1].path, [1])
  assert.equal(nestedDivs[1].direction, 'column')
  assert.equal(nestedDivs[1].left, 50)
  assert.equal(nestedDivs[1].top, 50)
  assert.equal(nestedDivs[1].width, 50)
  assert.equal(nestedDivs[1].branchSpan, 100)
})

test('resizeSplit adjusts adjacent weights, clamps minFraction in both directions, and ignores invalid inputs', () => {
  const twoRow: SplitLayout = { direction: 'row', children: [{ id: 'a' }, { id: 'b' }] }
  const resized = resizeSplit(twoRow, [], 0, 0.2)
  const rects = paneRects(resized)

  assert.ok(Math.abs(rects[0].width - 70) < 1e-6)
  assert.ok(Math.abs(rects[1].width - 30) < 1e-6)
  assert.ok(Math.abs(rects[0].width + rects[1].width - 100) < 1e-6)

  const maxRight = paneRects(resizeSplit(twoRow, [], 0, 0.9))

  assert.ok(Math.abs(maxRight[0].width - 85) < 1e-6)
  assert.ok(Math.abs(maxRight[1].width - 15) < 1e-6)

  const maxLeft = paneRects(resizeSplit(twoRow, [], 0, -0.9))

  assert.ok(Math.abs(maxLeft[0].width - 15) < 1e-6)
  assert.ok(Math.abs(maxLeft[1].width - 85) < 1e-6)

  assert.equal(resizeSplit(twoRow, [], 0, Number.NaN), twoRow)
  assert.equal(resizeSplit(twoRow, [5], 0, 0.1), twoRow)
  assert.equal(resizeSplit(twoRow, [], 3, 0.1), twoRow)
})

test('resizeSplit on nested path updates only the targeted branch', () => {
  const nested: SplitLayout = {
    direction: 'row',
    children: [{ id: 'a' }, { direction: 'column', children: [{ id: 'b' }, { id: 'c' }] }],
  }
  const updated = resizeSplit(nested, [1], 0, -0.2)
  const rects = paneRects(updated)

  assert.equal(rects[0].width, 50)
  assert.ok(Math.abs(rects[1].height - 30) < 1e-6)
  assert.ok(Math.abs(rects[2].height - 70) < 1e-6)
})

test('equalizeSplit restores equal panes, omits weights, and is a no-op when already unweighted', () => {
  const twoRow: SplitLayout = { direction: 'row', children: [{ id: 'a' }, { id: 'b' }] }

  assert.equal(equalizeSplit(twoRow, []), twoRow)

  const resized = resizeSplit(twoRow, [], 0, 0.25)
  const equalized = equalizeSplit(resized, [])

  assert.equal('weights' in equalized, false)
  assert.deepEqual(equalized, twoRow)
  const rects = paneRects(equalized)

  assert.equal(rects[0].width, 50)
  assert.equal(rects[1].width, 50)
})

test('splitPane, removePane, and swapPanes maintain valid weights', () => {
  const weighted: SplitLayout = {
    direction: 'row',
    children: [{ id: 'a' }, { id: 'b' }],
    weights: [0.3, 0.7],
  }

  // Adding a sibling in the same direction drops stale weights so all 3 panes share equally.
  const added = splitPane(weighted, 'b', 'c', 'row')

  assert.equal('weights' in added, false)
  assert.equal(paneRects(added)[0].width, 100 / 3)

  // Removing a pane from a 3-pane weighted branch preserves proportional weights.
  const threeWeighted: SplitLayout = {
    direction: 'row',
    children: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    weights: [0.2, 0.3, 0.5],
  }
  const removed = removePane(threeWeighted, 'b')

  assert.ok(removed && !('id' in removed))
  const removedRects = paneRects(removed)

  assert.ok(Math.abs(removedRects[0].width - 200 / 7) < 1e-6)
  assert.ok(Math.abs(removedRects[1].width - 500 / 7) < 1e-6)

  // Swapping panes preserves weights.
  const swapped = swapPanes(weighted, 'a', 'b')

  assert.ok(!('id' in swapped) && Array.isArray(swapped.weights))
  assert.deepEqual(swapped.weights, [0.3, 0.7])
})

test('splitWeights rejects non-integer path/index, non-finite or non-positive minFraction, and subnormal underflow', () => {
  const threeRow: SplitLayout = {
    direction: 'row',
    children: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
  }
  const weighted: SplitLayout = { ...threeRow, weights: [0.2, 0.3, 0.5] }

  assert.equal(resizeSplit(threeRow, [Number.NaN], 0, 0.1), threeRow)
  assert.equal(resizeSplit(threeRow, [0.5], 0, 0.1), threeRow)
  assert.equal(resizeSplit(threeRow, [], Number.NaN, 0.1), threeRow)
  assert.equal(resizeSplit(threeRow, [], 0.5, 0.1), threeRow)
  assert.equal(equalizeSplit(weighted, [Number.NaN]), weighted)
  assert.equal(equalizeSplit(weighted, [0.5]), weighted)

  const nanMin = resizeSplit(threeRow, [], 0, 0.5, Number.NaN)

  assert.ok(!('id' in nanMin) && Array.isArray(nanMin.weights))
  assert.ok(nanMin.weights.every((weight) => Number.isFinite(weight) && weight > 0))
  assert.ok(Math.abs(nanMin.weights[1] - 0.15) < 1e-6)

  for (const minFraction of [0, -0.5]) {
    const clamped = resizeSplit(threeRow, [], 0, 10, minFraction)

    assert.ok(!('id' in clamped) && Array.isArray(clamped.weights))
    assert.ok(clamped.weights.every((weight) => Number.isFinite(weight) && weight > 0))
  }

  assert.equal(
    validBranchWeights({
      direction: 'row',
      children: [{ id: 'a' }, { id: 'b' }],
      weights: [Number.MIN_VALUE, 1e10],
    }),
    null,
  )
})
