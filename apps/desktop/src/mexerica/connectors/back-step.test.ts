import assert from 'node:assert/strict'
import { test } from 'node:test'

import { offerBackStep, takeBackStep } from './back-step.ts'

test('Back closes the page open in this pane, and only while it is open', () => {
  const pane = {}
  const other = {}
  let closed = 0
  const withdraw = offerBackStep(pane, () => closed++)

  assert.equal(takeBackStep(other), false)
  assert.equal(takeBackStep(pane), true)
  assert.equal(closed, 1)
  withdraw()
  assert.equal(takeBackStep(pane), false)
  assert.equal(closed, 1)
})

test('withdrawing an older step keeps the one that replaced it', () => {
  const pane = {}
  const seen: string[] = []
  const withdraw = offerBackStep(pane, () => seen.push('list'))

  offerBackStep(pane, () => seen.push('connector'))
  withdraw()
  assert.equal(takeBackStep(pane), true)
  assert.deepEqual(seen, ['connector'])
})
