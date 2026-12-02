import assert from 'node:assert/strict'
import test from 'node:test'

import { mexeriquinhaState, stateFrames } from './mexeriquinhaState.ts'

import type { RuntimeExecution } from '../lib/runtimeExecution.ts'

const at = (snapshot: Partial<RuntimeExecution>) =>
  mexeriquinhaState({ state: 'idle', ...snapshot } as RuntimeExecution)

test('a failure outranks everything, then a pending question, then work', () => {
  assert.equal(at({ state: 'active', phase: 'failed', requestPending: true }), 'erro')
  assert.equal(at({ state: 'idle', phase: 'failed' }), 'erro')
  assert.equal(at({ state: 'active', requestPending: true }), 'precisa-resposta')
  assert.equal(
    at({ state: 'active', requests: [{ waitId: 'w', kind: 'question', createdAt: 1 }] }),
    'precisa-resposta',
  )
  assert.equal(at({ state: 'idle', requestPending: true }), 'precisa-resposta')
  assert.equal(at({ state: 'active', requests: [] }), 'trabalhando')
  assert.equal(at({ state: 'active' }), 'trabalhando')
})

test('a stopped or unreachable runtime sleeps; anything else is free', () => {
  assert.equal(at({ state: 'dormant' }), 'dormindo')
  assert.equal(at({ state: 'disconnected' }), 'dormindo')
  // An active turn whose runtime dropped is not working (runtimeTurnActive): it waits to come back.
  assert.equal(at({ state: 'active', phase: 'resume_disconnected' }), 'dormindo')
  assert.equal(at({ state: 'idle' }), 'livre')
  assert.equal(mexeriquinhaState(undefined), 'livre')
  for (const state of ['interrupted', 'unknown', 'unsupported'] as const)
    assert.equal(at({ state }), 'livre', state)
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
