import assert from 'node:assert/strict'
import { test } from 'node:test'

import { followPace, leavePace, listPollMs, wakeList } from './listPace.ts'

import type { AgentConversation } from '../../api/agent-types.ts'

const rows = [{ sessionId: 'a', runtimeState: { state: 'idle' } }] as AgentConversation[]
const running = [{ sessionId: 'a', runtimeState: { state: 'active' } }] as AgentConversation[]
let focused = true

Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: { hasFocus: () => focused },
})

test('a list is read slowly only while its changes are pushed and nothing happens', () => {
  assert.equal(listPollMs('t', rows, 0), 4_000)

  followPace('t', 0)
  assert.equal(listPollMs('t', rows, 59_999), 4_000)
  assert.equal(listPollMs('t', rows, 60_000), 7_000)
  assert.equal(listPollMs('t', undefined, 60_000), 4_000)
  assert.equal(listPollMs('t', running, 60_000), 4_000)
  assert.equal(listPollMs('other', rows, 60_000), 4_000)
  focused = false
  assert.equal(listPollMs('t', rows, 60_000), 10_000)
  focused = true

  leavePace('t')
  assert.equal(listPollMs('t', rows, 60_000), 4_000)
})

test('the first change after the calm asks for a read at once, and the pace is back', () => {
  followPace('t', 0)
  assert.equal(wakeList('t', 90_000), true)
  assert.equal(wakeList('t', 91_000), false)
  assert.equal(listPollMs('t', rows, 92_000), 4_000)
  leavePace('t')
  assert.equal(wakeList('t', 200_000), false)
})

test('a pending request keeps the fast pace even after a quiet minute in the background', () => {
  const pending = [{ runtimeState: { state: 'idle', requestPending: true } }] as AgentConversation[]

  followPace('pending', 0)
  focused = false
  try {
    assert.equal(listPollMs('pending', pending, 60_000), 4_000)
    assert.equal(listPollMs('pending', rows, 60_000), 10_000)
  } finally {
    focused = true
    leavePace('pending')
  }
})
