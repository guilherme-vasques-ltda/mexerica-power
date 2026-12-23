import assert from 'node:assert/strict'
import test from 'node:test'

import { chatRowIndicator } from '../lib/runtimeExecution.ts'

import { mexeriquinhaState, stateFrames } from './mexeriquinhaState.ts'

import type { RuntimeExecution } from '../lib/runtimeExecution.ts'

const at = (snapshot: Partial<RuntimeExecution>) =>
  mexeriquinhaState({ state: 'idle', ...snapshot } as RuntimeExecution)

test('a failure outranks everything, then a pending question, then work', () => {
  assert.equal(at({ state: 'active', phase: 'failed', requestPending: true }), 'erro')
  assert.equal(at({ state: 'idle', phase: 'failed' }), 'erro')
  for (const kind of ['question', 'agent-permission'])
    assert.equal(
      at({
        state: 'active',
        requestPending: true,
        requests: [{ waitId: 'w', kind, createdAt: 1 }],
      }),
      'precisa-resposta',
      kind,
    )
  // The prompt in flight asks nothing, and neither does a tool the device runs on its own.
  assert.equal(at({ state: 'active', requestPending: true, requests: [] }), 'trabalhando')
  assert.equal(
    at({
      state: 'active',
      requestPending: true,
      requests: [{ waitId: 't', kind: 'client-tool', createdAt: 1 }],
    }),
    'trabalhando',
  )
  assert.equal(at({ state: 'active', requests: [] }), 'trabalhando')
  assert.equal(at({ state: 'active' }), 'trabalhando')
})

test('the face shows a failure exactly where the chat row shows its error indicator', () => {
  const rowError = (snapshot: RuntimeExecution) => chatRowIndicator(snapshot, false) === 'error'
  const cases: Partial<RuntimeExecution>[] = [
    { state: 'idle', phase: 'resume_failed' },
    { state: 'dormant', phase: 'resume_failed' },
    { state: 'idle', phase: 'stopped' },
    { state: 'dormant', phase: 'failed' },
    { state: 'disconnected' },
    // An active turn whose runtime dropped is not working (runtimeTurnActive), and the row alerts.
    { state: 'active', phase: 'resume_disconnected' },
    { state: 'interrupted' },
    { state: 'unknown' },
    { state: 'unsupported' },
    // Waiting on the person does not hide an alert the row shows.
    { state: 'disconnected', requestPending: true },
  ]

  for (const snapshot of cases) {
    const full = { state: 'idle', ...snapshot } as RuntimeExecution

    assert.equal(rowError(full), true, JSON.stringify(snapshot))
    assert.equal(mexeriquinhaState(full), 'erro', JSON.stringify(snapshot))
  }
  // And nowhere else: what the row leaves calm, the face does too.
  for (const snapshot of [
    { state: 'idle' },
    { state: 'idle', phase: 'interrupted' },
    { state: 'idle', phase: 'completed' },
    { state: 'dormant' },
    { state: 'active' },
  ] as RuntimeExecution[]) {
    assert.equal(rowError(snapshot), false, JSON.stringify(snapshot))
    assert.notEqual(mexeriquinhaState(snapshot), 'erro', JSON.stringify(snapshot))
  }
})

test('a dormant runtime sleeps; idle is free, whatever its last stop', () => {
  assert.equal(at({ state: 'dormant' }), 'dormindo')
  assert.equal(at({ state: 'idle' }), 'livre')
  assert.equal(at({ state: 'idle', phase: 'interrupted' }), 'livre')
  assert.equal(mexeriquinhaState(undefined), 'livre')
})

const near = (ms: number, target: number, slack: number) =>
  assert.ok(Math.abs(ms - target) <= slack, `${String(ms)} is not about ${String(target)}`)

test('work alternates its two frames briskly and sleep slowly', () => {
  const work = stateFrames('trabalhando')

  assert.deepEqual(
    work.map(({ frame }) => frame),
    ['trabalhando-1', 'trabalhando-2'],
  )
  for (const { ms } of work) near(ms, 450, 100)
  const sleep = stateFrames('dormindo')

  assert.deepEqual(
    sleep.map(({ frame }) => frame),
    ['dormindo-1', 'dormindo-2'],
  )
  for (const { ms } of sleep) near(ms, 1600, 300)
})

test('free stays open-eyed most of the time and blinks briefly every few seconds', () => {
  const free = stateFrames('livre')

  assert.equal(free[0].frame, 'livre-1')
  assert.ok(free[0].ms >= 4000)
  const blink = free.find(({ frame }) => frame === 'piscar')

  assert.ok(blink)
  near(blink.ms, 160, 60)
  assert.equal(free.filter(({ frame }) => frame !== 'livre-1' && frame !== 'piscar').length, 0)
})

test('a failure and a pending question hold one frame', () => {
  assert.deepEqual(
    stateFrames('erro').map(({ frame }) => frame),
    ['erro'],
  )
  assert.deepEqual(
    stateFrames('precisa-resposta').map(({ frame }) => frame),
    ['precisa-resposta'],
  )
})
