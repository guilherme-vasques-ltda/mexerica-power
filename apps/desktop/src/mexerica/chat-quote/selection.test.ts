// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { MAX_QUOTE_TEXT_CHARS, sanitizeQuoteSelectionText } from './contract.ts'
import { computePopoverPosition } from './selection.ts'

test('sanitizeQuoteSelectionText normalizes whitespace, strips control chars, and bounds length', () => {
  assert.equal(sanitizeQuoteSelectionText('   \n\t  '), '')
  assert.equal(
    sanitizeQuoteSelectionText('  foo\u0007\t\tbar \r\n\r\n\r\n baz  '),
    'foo bar\n\nbaz',
  )

  const longInput = 'x'.repeat(MAX_QUOTE_TEXT_CHARS + 30)
  const bounded = sanitizeQuoteSelectionText(longInput)

  assert.equal(Array.from(bounded).length, MAX_QUOTE_TEXT_CHARS)
  assert.ok(bounded.endsWith('…'))
})

test('computePopoverPosition centers above selection when there is room', () => {
  const pos = computePopoverPosition(
    { top: 200, bottom: 224, left: 300, width: 100, height: 24 },
    { width: 88, height: 32 },
    { width: 1000, height: 800 },
  )

  assert.equal(pos.placement, 'above')
  assert.equal(pos.top, 160)
  assert.equal(pos.left, 306)
})

test('computePopoverPosition flips below when selection is near top edge and clamps horizontally', () => {
  const nearTopLeft = computePopoverPosition(
    { top: 18, bottom: 38, left: 2, width: 30, height: 20 },
    { width: 88, height: 32 },
    { width: 600, height: 500 },
  )

  assert.equal(nearTopLeft.placement, 'below')
  assert.equal(nearTopLeft.top, 46)
  assert.equal(nearTopLeft.left, 12)

  const nearRightBottom = computePopoverPosition(
    { top: 470, bottom: 495, left: 570, width: 40, height: 25 },
    { width: 88, height: 32 },
    { width: 600, height: 500 },
  )

  assert.equal(nearRightBottom.placement, 'above')
  assert.equal(nearRightBottom.left, 500)
  assert.equal(nearRightBottom.top, 430)
})

test('computePopoverPosition clamps below placement to bottom viewport bound', () => {
  const tinyViewport = computePopoverPosition(
    { top: 20, bottom: 190, left: 40, width: 40, height: 170 },
    { width: 88, height: 32 },
    { width: 300, height: 200 },
  )

  assert.equal(tinyViewport.placement, 'below')
  assert.equal(tinyViewport.top, 156)
})
