import assert from 'node:assert/strict'
import test from 'node:test'
import { cornerActionGate } from './action-gate.ts'

test('refusing never needs focus and approving never works without it', () => {
  const yes = { type: 'answer', id: 'ticket', yes: true } as const

  assert.equal(cornerActionGate({ ...yes, yes: false }, false, 0, true), 'allow')
  assert.equal(cornerActionGate(yes, false, 700, true), 'focus-required')
  assert.equal(cornerActionGate(yes, true, 700, true), 'allow')
  assert.equal(cornerActionGate(yes, true, 700, false), 'focus-required')
  assert.equal(cornerActionGate({ type: 'expand' }, false, 0, true), 'allow')
  assert.equal(cornerActionGate({ type: 'stop' }, false, 0, true), 'allow')
  assert.equal(cornerActionGate({ type: 'take' }, false, 0, true), 'ignore')
})

test('a click already on its way before the new question appeared cannot approve', () => {
  const yes = { type: 'answer', id: 'ticket', yes: true } as const

  for (const ms of [0, 120, 699]) assert.equal(cornerActionGate(yes, true, ms, true), 'ignore')
  assert.equal(cornerActionGate(yes, true, 700, true), 'allow')
})
