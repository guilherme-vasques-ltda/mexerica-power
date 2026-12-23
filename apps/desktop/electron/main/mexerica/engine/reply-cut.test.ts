import assert from 'node:assert/strict'
import { test } from 'node:test'

import { replyCut } from './reply-cut.ts'

test('only a last message the model stopped at the output limit is a cut reply', () => {
  assert.equal(replyCut([{ stopReason: 'stop' }, { stopReason: 'length' }]), true)
  assert.equal(replyCut([{ stopReason: 'length' }, { stopReason: 'stop' }]), false)
  for (const last of [null, 'length', {}, { stopReason: 'aborted' }])
    assert.equal(replyCut([last]), false)
  assert.equal(replyCut([]), false)
})
