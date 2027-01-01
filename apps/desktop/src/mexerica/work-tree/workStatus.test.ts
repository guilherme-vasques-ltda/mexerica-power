import assert from 'node:assert/strict'
import { test } from 'node:test'

import { workStatusOf } from './workStatus.ts'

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

test('a turn that ended after nobody approved its step is not done, unless it was recorded', () => {
  assert.equal(workStatusOf({ expiredApproval: true }, ended), 'unconfirmed')
  assert.equal(workStatusOf({ ...checkpoint('done'), expiredApproval: true }, ended), 'done')
  assert.equal(workStatusOf({ expiredApproval: true }, { state: 'active' }), 'running')
})

test('a message that waits for its turn is queued, whatever the last turn left', () => {
  assert.equal(workStatusOf({ queued: true }, ended), 'queued')
  assert.equal(workStatusOf({ queued: true }, { ...idle, phase: 'failed' }), 'queued')
  assert.equal(workStatusOf({ queued: true }, { state: 'active' }), 'running')
  assert.equal(workStatusOf({ ...question(), queued: true }, idle), 'waiting')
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

const report = (status: 'waiting' | 'ready' | 'blocked' | 'failed' | 'done', day = 2) => ({
  taskReport: { status, at: `2026-12-0${String(day)}T00:00:00Z` },
})
const dated = (status: 'working' | 'blocked' | 'done', day: number) => ({
  checkpoint: { status, summary: 's', updatedAt: `2026-12-0${String(day)}T00:00:00Z` },
})
const gone = [undefined, { state: 'dormant' } as const, { state: 'disconnected' } as const]

test('a report stands once the runtime state is gone', () => {
  for (const runtime of gone) {
    assert.equal(workStatusOf(report('done'), runtime), 'done')
    assert.equal(workStatusOf(report('failed'), runtime), 'failed')
    assert.equal(workStatusOf(report('ready'), runtime), 'review')
    assert.equal(workStatusOf(report('waiting'), runtime), 'paused')
    assert.equal(workStatusOf(report('blocked'), runtime), 'blocked')
  }
})

test('a newer turn outranks an old report while it runs, and when it fails', () => {
  assert.equal(workStatusOf(report('done'), { state: 'active' }), 'running')
  assert.equal(workStatusOf(report('done'), { ...idle, phase: 'failed' }), 'failed')
  assert.equal(
    workStatusOf(report('done'), { ...idle, lastOutcome: { error: { message: 'x' } } }),
    'failed',
  )
  assert.equal(workStatusOf({ ...report('done'), ...question() }, idle), 'waiting')
  assert.equal(workStatusOf(report('failed'), ended), 'failed')
})

test('the newer of report and checkpoint wins', () => {
  assert.equal(workStatusOf({ ...report('done', 2), ...dated('blocked', 3) }, idle), 'blocked')
  assert.equal(workStatusOf({ ...report('done', 3), ...dated('blocked', 2) }, idle), 'done')
  assert.equal(workStatusOf({ ...report('failed', 2), ...dated('done', 3) }, idle), 'done')
  assert.equal(workStatusOf({ ...report('failed', 3), ...dated('done', 2) }, idle), 'failed')
  assert.equal(workStatusOf({ ...report('done', 2), ...dated('working', 3) }, ended), 'unconfirmed')
})

test('without proof nothing is done', () => {
  for (const state of ['disconnected', 'unknown', 'interrupted', 'unsupported'] as const)
    assert.equal(workStatusOf({}, { state }), 'unconfirmed')
  for (const phase of ['stopped', 'interrupted', 'resume_disconnected'])
    assert.equal(workStatusOf({}, { ...ended, phase }), 'unconfirmed')
  assert.equal(workStatusOf({}, undefined), 'unconfirmed')
  assert.equal(workStatusOf({}, idle), 'unconfirmed')
  assert.equal(workStatusOf(checkpoint('working'), idle), 'unconfirmed')
  assert.equal(workStatusOf(checkpoint('working'), ended), 'unconfirmed')
  for (const stopReason of ['cancelled', 'max_tokens'])
    assert.equal(
      workStatusOf({}, { ...idle, lastOutcome: { result: { stopReason } } }),
      'unconfirmed',
    )
})

test('a live bad end outranks a stored done, and a lost link alone does not', () => {
  const bad: RuntimeExecution[] = [
    { ...idle, lastOutcome: { result: { stopReason: 'cancelled' } } },
    { ...idle, lastOutcome: { stopReason: 'max_tokens' } },
    { ...idle, lastOutcome: { result: { stopReason: 'refusal' } } },
    { ...idle, phase: 'stopped' },
    { ...idle, phase: 'interrupted' },
    { ...idle, phase: 'resume_disconnected' },
    { state: 'interrupted' },
  ]

  for (const runtime of bad) {
    assert.equal(workStatusOf(report('done'), runtime), 'unconfirmed')
    assert.equal(workStatusOf(checkpoint('done'), runtime), 'unconfirmed')
  }
  for (const state of ['disconnected', 'unknown'] as const)
    assert.equal(workStatusOf(report('done'), { state }), 'done')
  assert.equal(workStatusOf(report('failed'), ended), 'failed')
  assert.equal(workStatusOf(report('blocked'), ended), 'blocked')
})

test('a turn being resumed is running', () => {
  for (const phase of ['resume_pending', 'resuming'])
    assert.equal(
      workStatusOf(report('done'), { state: 'idle', schemaVersion: 2, phase }),
      'running',
    )
})

const asking: RuntimeExecution = {
  state: 'active',
  requests: [{ waitId: 'w', kind: 'agent-permission', ref: 'r', createdAt: 1 }],
}
const card = (status: 'waiting' | 'answered', canAnswer: boolean) => ({
  approvalCards: [
    { waitId: 'w', toolCallId: 'r', toolName: 't', askedAt: '2026-12-01', status, canAnswer },
  ],
})

test('who can only read is never told the work waits for them', () => {
  assert.equal(workStatusOf({ ...question(), readOnly: true }, idle), 'paused')
  assert.equal(workStatusOf({ readOnly: true }, asking), 'paused')
  assert.equal(workStatusOf({ ...card('waiting', true), readOnly: true }, idle), 'paused')
  assert.equal(workStatusOf(card('waiting', false), asking), 'paused')
  assert.equal(workStatusOf(card('waiting', false), idle), 'paused')
  assert.equal(workStatusOf(card('waiting', true), asking), 'waiting')
})

test('a waiting approval card counts when the live request is gone or stale', () => {
  assert.equal(workStatusOf(card('waiting', true), { state: 'active' }), 'waiting')
  assert.equal(workStatusOf(card('waiting', true), undefined), 'waiting')
  assert.equal(workStatusOf(card('answered', true), asking), 'running')
})

const done = {
  checkpoint: { status: 'done' as const, summary: 's', updatedAt: '2026-12-31T00:00:00Z' },
}
const lastTurn = (ended: 'normal' | 'interrupted' | 'failed', at: string) => ({
  workExecution: { lastTurn: { at, ended, models: null } },
})

test('a turn that failed or stopped after the record wins over done', () => {
  const later = '2026-12-31T00:05:00Z'

  assert.equal(workStatusOf({ ...done, ...lastTurn('failed', later) }, undefined), 'failed')
  assert.equal(
    workStatusOf({ ...done, ...lastTurn('interrupted', later) }, undefined),
    'unconfirmed',
  )
  assert.equal(workStatusOf({ ...done, ...lastTurn('normal', later) }, undefined), 'done')
  const report = { taskReport: { status: 'done' as const, at: '2026-12-31T00:00:00Z' } }

  assert.equal(workStatusOf({ ...report, ...lastTurn('failed', later) }, idle), 'failed')
})

test('a turn record older than the report changes nothing', () => {
  const earlier = '2026-12-30T23:00:00Z'

  assert.equal(workStatusOf({ ...done, ...lastTurn('failed', earlier) }, undefined), 'done')
  assert.equal(workStatusOf({ ...done, ...lastTurn('interrupted', earlier) }, ended), 'done')
})

test('a job with no report still says it failed once the runtime state is gone', () => {
  const failed = lastTurn('failed', '2026-12-31T00:05:00Z')

  assert.equal(workStatusOf(failed, undefined), 'failed')
  assert.equal(workStatusOf(failed, idle), 'failed')
  assert.equal(workStatusOf(failed, { state: 'disconnected' }), 'failed')
  assert.equal(workStatusOf(failed, ended), 'done')
  assert.equal(workStatusOf(lastTurn('normal', '2026-12-31T00:05:00Z'), idle), 'unconfirmed')
})

test('without the field from the server the rule stays as it was', () => {
  assert.equal(workStatusOf(done, undefined), 'done')
  assert.equal(workStatusOf(done, { ...idle, state: 'interrupted' }), 'unconfirmed')
})
