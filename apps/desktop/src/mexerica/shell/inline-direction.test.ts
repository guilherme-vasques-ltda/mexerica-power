// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fromInlineStart, towardInlineStart } from './inline-direction.ts'

test('the pointer distance counts from the left, or from the right in RTL', () => {
  assert.equal(fromInlineStart(100, false, 1200), 100)
  assert.equal(fromInlineStart(1100, true, 1200), 100)
})

test('sliding toward the start goes left, or right in RTL', () => {
  assert.equal(
    towardInlineStart('calc(100% + 52px)', false),
    'translateX(calc(-1 * calc(100% + 52px)))',
  )
  assert.equal(towardInlineStart('calc(100% + 52px)', true), 'translateX(calc(100% + 52px))')
})
