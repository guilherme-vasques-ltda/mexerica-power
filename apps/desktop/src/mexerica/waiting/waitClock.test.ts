import assert from 'node:assert/strict'
import { test } from 'node:test'

import { endWait, waitLeft, waitStartedAt } from './waitClock.ts'

test('a wait keeps its first moment until it ends', () => {
  assert.equal(waitStartedAt('a', 1_000), 1_000)
  // Coming back to the conversation later counts from where it began.
  assert.equal(waitStartedAt('a', 9_000), 1_000)
  endWait('a')
  assert.equal(waitStartedAt('a', 9_000), 9_000)
})

test('the time left runs from the start, also with the clock set back', () => {
  assert.equal(waitLeft(1_000, 10_000, 1_000), 10_000)
  assert.equal(waitLeft(1_000, 10_000, 10_000), 1_000)
  assert.equal(waitLeft(1_000, 10_000, 11_000), 0)
  assert.equal(waitLeft(1_000, 10_000, 60_000), 0)
  assert.equal(waitLeft(1_000, 10_000, 0), 10_000)
})
