// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { frameChanged, FRAME_GRID } from './capture-adapter.ts'
import { verifyNativeAction } from './execution-adapter.ts'

test('B2 an independent color change cannot verify an unconfirmed AX press', () => {
  const size = FRAME_GRID.width * FRAME_GRID.height * 4
  const before = Buffer.alloc(size, 15)
  const after = Buffer.alloc(size, 180)

  assert.equal(frameChanged(before, after), true)
  const receipt = {
    verification: 'unknown',
    evidence: { via: 'ax-press', verified: false, observedSummary: 'unconfirmed' },
  } as const

  assert.deepEqual(verifyNativeAction('click', receipt), receipt)
  assert.deepEqual(
    verifyNativeAction('click', {
      verification: 'verified',
      evidence: { via: 'ax-press', verified: true, observedSummary: 'content_changed' },
    }),
    receipt,
  )
})
