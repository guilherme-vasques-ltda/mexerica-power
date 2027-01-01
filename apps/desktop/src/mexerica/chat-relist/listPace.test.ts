import assert from 'node:assert/strict'
import { test } from 'node:test'

import { followPace, isResting, leavePace, listPollMs, sidePollMs, wakeList } from './listPace.ts'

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
  assert.equal(listPollMs('t', rows, 14_999), 4_000)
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

test('a list rests only while every row says that its new activity is pushed', () => {
  const [row] = rows as [AgentConversation]
  const told = { ...row, activityPushed: true }
  const large = { ...row, activityPushed: false }

  followPace('rest', 0)
  assert.equal(listPollMs('rest', [told, told], 14_999), 4_000)
  assert.equal(listPollMs('rest', [told, large], 60_000), 7_000)
  assert.equal(listPollMs('rest', [told, row], 60_000), 7_000, 'a server that does not say')
  assert.equal(isResting('rest'), false)
  assert.equal(listPollMs('rest', [told, told], 60_000), 30_000)
  assert.equal(isResting('rest'), true)

  assert.equal(wakeList('rest', 61_000), true)
  assert.equal(isResting('rest'), false)
  assert.equal(listPollMs('rest', [told, told], 62_000), 4_000)

  listPollMs('rest', [told], 90_000)
  leavePace('rest')
  assert.equal(isResting('rest'), false)
  assert.equal(listPollMs('rest', [told, told], 90_000), 4_000, 'the push went away')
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

test('what shows beside the lists rests with them, and no longer', () => {
  const told = { ...rows[0], activityPushed: true } as AgentConversation

  followPace('side', 0)
  assert.equal(sidePollMs('side', 10_000), 10_000)
  listPollMs('side', [told], 60_000)
  assert.equal(sidePollMs('side', 10_000), 30_000)
  assert.equal(sidePollMs('side', 30_000), 60_000)
  wakeList('side', 61_000)
  assert.equal(sidePollMs('side', 10_000), 10_000)
  listPollMs('side', [told], 90_000)
  leavePace('side')
  assert.equal(sidePollMs('side', 10_000), 10_000)
})
