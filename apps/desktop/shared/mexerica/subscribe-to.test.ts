import assert from 'node:assert/strict'
import { test } from 'node:test'

import { subscribeTo } from './subscribe-to.ts'

test('a listener is in the set until its own unsubscribe, which answers nothing', () => {
  const listeners = new Set<() => void>()
  const subscribe = subscribeTo(listeners)
  const [first, second] = [() => {}, () => {}]
  const leave = subscribe(first)

  subscribe(second)
  assert.deepEqual([...listeners], [first, second])
  assert.equal(leave(), undefined)
  leave()
  assert.deepEqual([...listeners], [second])
})
