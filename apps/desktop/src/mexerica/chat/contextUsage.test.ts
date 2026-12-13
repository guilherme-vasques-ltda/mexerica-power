import assert from 'node:assert/strict'
import test from 'node:test'

import { publishRuntimeStates, runtimeStateOf } from '../../lib/agentRuntimeStates.ts'

import { currentContextUsage } from './contextUsage.ts'

import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

const config = {
  saving: false,
  data: {
    status: 'ready' as const,
    options: [
      { kind: 'model' as const, id: 'model', name: 'Model', currentValue: 'selected', options: [] },
    ],
  },
}
const usage = { model: 'selected', usedTokens: 716, limitTokens: 1000 }
const idle: RuntimeExecution = {
  schemaVersion: 2,
  state: 'idle',
  phase: 'idle',
  epoch: 'outer-a',
  providerEpoch: 'inner-a',
  revision: 4,
  contextUsage: usage,
}

test('each chat uses the current runtime snapshot and forgets the reading on a new turn or runtime', () => {
  const session = 'chat-one'
  const reading = () => currentContextUsage(runtimeStateOf(session), config)

  publishRuntimeStates([[session, idle]])
  assert.deepEqual(reading(), usage)
  assert.equal(currentContextUsage(runtimeStateOf('other-chat'), config), undefined)
  publishRuntimeStates([[session, { ...idle, revision: 5, state: 'active' }]])
  assert.equal(reading(), undefined)
  publishRuntimeStates([[session, { ...idle, revision: 6, contextUsage: undefined }]])
  publishRuntimeStates([[session, idle]])
  assert.equal(reading(), undefined)
  publishRuntimeStates([
    [session, { ...idle, epoch: 'outer-b', revision: 0, contextUsage: undefined }],
  ])
  publishRuntimeStates([[session, { ...idle, revision: 7 }]])
  assert.equal(reading(), undefined)
})

test('a different, queued, unavailable or unconfirmed model never reuses a previous reading', () => {
  for (const change of [
    { saving: true },
    { queued: [{ configId: 'model', value: 'other' }] },
    { error: 'unavailable' },
    { writeError: 'unconfirmed' },
    { data: undefined },
    { data: { ...config.data, status: 'offline' as const } },
    { data: { ...config.data, options: [] } },
  ])
    assert.equal(currentContextUsage(idle, { ...config, ...change }), undefined)
  assert.equal(currentContextUsage({ ...idle, providerEpoch: undefined }, config), undefined)
  assert.equal(currentContextUsage({ ...idle, phase: 'cancelled' }, config), undefined)
  assert.equal(currentContextUsage(undefined, config), undefined)
  for (const bad of [
    { model: 'other' },
    { usedTokens: 1001 },
    { usedTokens: 0.1 },
    { limitTokens: 0 },
  ])
    assert.equal(
      currentContextUsage({ ...idle, contextUsage: { ...usage, ...bad } }, config),
      undefined,
    )
})
