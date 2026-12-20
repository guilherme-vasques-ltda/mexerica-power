import assert from 'node:assert/strict'
import { test } from 'node:test'

import { runFailed } from './runFailed.ts'

test('a run the person stopped is not counted as failed', () => {
  assert.equal(runFailed({ state: 'idle', schemaVersion: 2, phase: 'stopped' }), false)
  assert.equal(runFailed({ state: 'dormant', schemaVersion: 2, phase: 'stopped' }), false)
})

test('a failed or resumed-failed run counts as failed', () => {
  assert.equal(runFailed({ state: 'idle', schemaVersion: 2, phase: 'failed' }), true)
  assert.equal(runFailed({ state: 'idle', schemaVersion: 2, phase: 'resume_failed' }), true)
  assert.equal(runFailed({ state: 'dormant', schemaVersion: 2, phase: 'resume_failed' }), true)
})

test('a run outside idle and dormant counts, while an active turn does not', () => {
  assert.equal(runFailed({ state: 'disconnected', schemaVersion: 2 }), true)
  assert.equal(runFailed({ state: 'interrupted', schemaVersion: 2 }), true)
  assert.equal(runFailed({ state: 'active', schemaVersion: 2, phase: 'running' }), false)
  assert.equal(runFailed({ state: 'active', schemaVersion: 2, phase: 'resume_disconnected' }), true)
  assert.equal(runFailed(undefined), false)
  assert.equal(runFailed({ state: 'idle', schemaVersion: 2 }), false)
})
