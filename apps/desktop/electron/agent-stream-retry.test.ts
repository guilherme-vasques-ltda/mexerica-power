import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { followsExistingChat } from './agent-stream-retry.ts'

const initial = {
  explicitResume: false,
  attempted: false,
  resumeFrom: 0,
  rejectedBeforeAdmission: false,
}

describe('agent stream retry safety', () => {
  it('follows after a send even without headers or output, and always follows with a cursor', () => {
    assert.equal(followsExistingChat(initial), false)
    assert.equal(followsExistingChat({ ...initial, attempted: true }), true)
    assert.equal(followsExistingChat({ ...initial, resumeFrom: 2 }), true)
  })

  it('honors a pre-admission refusal only for a send, never for an explicit follow', () => {
    const rejected = { ...initial, attempted: true, rejectedBeforeAdmission: true }

    assert.equal(followsExistingChat(rejected), false)
    assert.equal(followsExistingChat({ ...initial, explicitResume: true }), true)
    assert.equal(followsExistingChat({ ...rejected, explicitResume: true }), true)
  })
})
