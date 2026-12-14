import assert from 'node:assert/strict'
import test from 'node:test'

import {
  handleTurnGuardFrame,
  quietMinutes,
  resetTurnGuardsForTest,
  subscribeTurnGuards,
  turnGuardState,
} from './turnGuards.ts'

test('takes only turn guard frames', () => {
  resetTurnGuardsForTest()
  assert.equal(handleTurnGuardFrame('s1', { type: 'text-delta', delta: 'x' }), false)
  assert.equal(turnGuardState('s1'), undefined)
})

test('keeps the latest repeat count and the quiet state per stream', () => {
  resetTurnGuardsForTest()
  let calls = 0
  const stop = subscribeTurnGuards(() => {
    calls++
  })

  handleTurnGuardFrame('s1', {
    type: 'atlas-turn-guard',
    guard: 'repeat',
    toolCallId: 'a',
    count: 3,
  })
  handleTurnGuardFrame('s1', { type: 'atlas-turn-guard', guard: 'quiet', quiet: true, since: 1000 })
  assert.deepEqual(turnGuardState('s1'), {
    repeat: { count: 3, toolCallId: 'a' },
    quietSince: 1000,
  })
  handleTurnGuardFrame('s1', {
    type: 'atlas-turn-guard',
    guard: 'repeat',
    toolCallId: 'b',
    count: 6,
  })
  handleTurnGuardFrame('s1', {
    type: 'atlas-turn-guard',
    guard: 'quiet',
    quiet: false,
    since: 2000,
  })
  assert.deepEqual(turnGuardState('s1'), { repeat: { count: 6, toolCallId: 'b' } })
  assert.equal(turnGuardState('s2'), undefined)
  assert.equal(calls, 4)
  stop()
})

test('a malformed or unknown guard is swallowed without changing state', () => {
  resetTurnGuardsForTest()
  assert.equal(
    handleTurnGuardFrame('s1', { type: 'atlas-turn-guard', guard: 'repeat', count: 'x' }),
    true,
  )
  assert.equal(
    handleTurnGuardFrame('s1', { type: 'atlas-turn-guard', guard: 'future-guard' }),
    true,
  )
  assert.equal(turnGuardState('s1'), undefined)
})

test('holds a bounded number of streams', () => {
  resetTurnGuardsForTest()
  for (let i = 0; i < 100; i++)
    handleTurnGuardFrame(`s${String(i)}`, {
      type: 'atlas-turn-guard',
      guard: 'repeat',
      toolCallId: 't',
      count: 3,
    })
  assert.equal(turnGuardState('s0'), undefined)
  assert.ok(turnGuardState('s99'))
})

test('counts quiet time in whole minutes, at least one', () => {
  assert.equal(quietMinutes(0, 10_000), 1)
  assert.equal(quietMinutes(0, 8 * 60_000 + 5_000), 8)
})
