import assert from 'node:assert/strict'
import { test } from 'node:test'

import { recentWorkStatusOf, workStatusOf } from './workStatus.ts'

import type { AgentInputRequest } from '../../api/agent-types.ts'
import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

const idle: RuntimeExecution = { state: 'idle', schemaVersion: 2, phase: 'idle' }
const ended: RuntimeExecution = { ...idle, lastOutcome: { result: { stopReason: 'end_turn' } } }
const checkpoint = (status: 'working' | 'waiting' | 'blocked' | 'done') => ({
  checkpoint: { status, summary: 's', updatedAt: '2026-12-31T00:00:00Z' },
})
const question = (extra: Partial<AgentInputRequest> = {}) => ({
  inputRequests: [
    {
      id: 'q',
      category: 'preference' as const,
      question: '?',
      askedAt: '2026-12-31T00:00:00Z',
      status: 'open' as const,
      ...extra,
    },
  ],
})

test('each status needs its own proof', () => {
  const approval: RuntimeExecution = {
    state: 'active',
    requests: [{ waitId: 'w', kind: 'agent-permission', ref: 'r', createdAt: 1 }],
  }

  assert.equal(workStatusOf(question(), idle), 'waiting')
  assert.equal(workStatusOf({}, approval), 'waiting')
  assert.equal(workStatusOf({}, { state: 'active' }), 'running')
  assert.equal(
    workStatusOf({}, { state: 'idle', schemaVersion: 2, phase: 'background_tools' }),
    'running',
  )
  assert.equal(workStatusOf({}, { ...idle, phase: 'failed' }), 'failed')
  assert.equal(workStatusOf({}, { ...idle, phase: 'resume_failed' }), 'failed')
  assert.equal(workStatusOf({}, { ...idle, lastOutcome: { error: { message: 'x' } } }), 'failed')
  assert.equal(workStatusOf(checkpoint('waiting'), idle), 'paused')
  assert.equal(workStatusOf(question({ snoozedUntil: '2999-01-01T00:00:00Z' }), ended), 'paused')
  assert.equal(workStatusOf(checkpoint('blocked'), ended), 'blocked')
  assert.equal(workStatusOf(checkpoint('done'), undefined), 'done')
  assert.equal(workStatusOf(checkpoint('done'), idle), 'done')
  assert.equal(workStatusOf({}, ended), 'done')
  assert.equal(workStatusOf({}, { ...idle, lastOutcome: { stopReason: 'end_turn' } }), 'done')
})

test('without proof nothing is done', () => {
  for (const state of ['disconnected', 'unknown', 'interrupted', 'unsupported'] as const) {
    assert.equal(workStatusOf({}, { state }), 'unconfirmed')
    assert.equal(workStatusOf(checkpoint('done'), { state }), 'unconfirmed')
  }
  for (const phase of ['stopped', 'interrupted', 'resume_disconnected'])
    assert.equal(workStatusOf({}, { ...ended, phase }), 'unconfirmed')
  assert.equal(workStatusOf({}, undefined), 'unconfirmed')
  assert.equal(workStatusOf({}, idle), 'unconfirmed')
  assert.equal(workStatusOf(checkpoint('working'), idle), 'unconfirmed')
  assert.equal(workStatusOf(checkpoint('working'), ended), 'unconfirmed')
  for (const stopReason of ['cancelled', 'max_tokens'])
    assert.equal(
      workStatusOf(checkpoint('done'), { ...idle, lastOutcome: { result: { stopReason } } }),
      'unconfirmed',
    )
})

test('the line under a conversation keeps a runtime at rest as finished, and no other doubt', () => {
  assert.equal(recentWorkStatusOf({}, idle), 'done')
  assert.equal(recentWorkStatusOf({}, { state: 'dormant' }), 'done')
  assert.equal(recentWorkStatusOf({}, undefined), 'unconfirmed')
  assert.equal(recentWorkStatusOf({}, { state: 'disconnected' }), 'unconfirmed')
  assert.equal(recentWorkStatusOf({}, { ...idle, phase: 'stopped' }), 'unconfirmed')
  assert.equal(recentWorkStatusOf({}, { ...idle, phase: 'failed' }), 'failed')
  assert.equal(recentWorkStatusOf(checkpoint('working'), idle), 'unconfirmed')
})
