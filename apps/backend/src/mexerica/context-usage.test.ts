import { expect, test } from 'bun:test'

import { parseSessionExecutionState } from '@/lib/claude-code-preview/runtime-execution-snapshot'

const idle = {
  schemaVersion: 2,
  state: 'idle' as const,
  phase: 'idle',
  label: 'Ready',
  epoch: 'session-one',
  revision: 3,
  tools: [],
  actions: { send: true, cancel: false, steer: false },
}
const reading = { model: 'selected', usedTokens: 25, limitTokens: 100 }

test('only the model and the reported window cross the runtime status boundary', () => {
  const status = parseSessionExecutionState({
    ...idle,
    contextUsage: { ...reading, _meta: { private: true }, cost: 1 },
  })

  expect(status.contextUsage).toEqual(reading)
  expect(parseSessionExecutionState({ ...idle })).toEqual(idle)
})

test('context is optional and a broken reading never prevents the next prompt', () => {
  for (const bad of [
    { usedTokens: 101 },
    { usedTokens: -1 },
    { usedTokens: 1.2 },
    { usedTokens: '25' },
    { limitTokens: 0 },
    { limitTokens: Number.POSITIVE_INFINITY },
    { model: '' },
    { model: 'm'.repeat(501) },
  ]) {
    expect(parseSessionExecutionState({ ...idle, contextUsage: { ...reading, ...bad } })).toEqual(
      idle,
    )
  }
  for (const phase of ['failed', 'configuring', 'cancelled']) {
    expect(
      parseSessionExecutionState({ ...idle, phase, contextUsage: reading }).contextUsage,
    ).toBeUndefined()
  }
})
