import assert from 'node:assert/strict'
import test from 'node:test'
import { cornerActionGate } from './action-gate.ts'

test('refusing never needs focus and approving never works without it', () => {
  const yes = { type: 'answer', id: 'ticket', yes: true } as const

  assert.equal(cornerActionGate({ ...yes, yes: false }, false), 'allow')
  assert.equal(cornerActionGate(yes, false), 'focus-required')
  assert.equal(cornerActionGate(yes, true), 'allow')
  assert.equal(cornerActionGate({ type: 'expand' }, false), 'allow')
  assert.equal(cornerActionGate({ type: 'take' }, false), 'ignore')
})
