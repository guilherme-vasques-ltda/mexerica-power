import assert from 'node:assert/strict'
import { test } from 'node:test'

import { usageHoldNotice } from '../../components/agent/panel/queuedAutoSend.ts'
import { queueHoldOf } from './hold.ts'

test('a queue waiting for memory says so, and never as a usage limit', () => {
  const memory = usageHoldNotice(queueHoldOf({ memoryHeld: true }))

  assert.match(memory?.text ?? '', /no free memory/)
  assert.match(usageHoldNotice(queueHoldOf({ held: {} }))?.text ?? '', /usage/iu)
  assert.equal(usageHoldNotice(queueHoldOf({})), null)
})
