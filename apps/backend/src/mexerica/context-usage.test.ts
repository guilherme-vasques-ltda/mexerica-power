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

const detail = {
  freshTokens: 1200,
  cacheReadTokens: 48000,
  cacheWriteTokens: 900,
  outputTokens: 640,
}

test('the last reply counts pass through when the runtime reports them', () => {
  const full = parseSessionExecutionState({
    ...idle,
    contextUsage: { ...reading, ...detail },
  }).contextUsage

  expect(full).toEqual({ ...reading, ...detail })
  expect(
    parseSessionExecutionState({
      ...idle,
      contextUsage: { ...reading, freshTokens: 7, outputTokens: 3 },
    }).contextUsage,
  ).toEqual({ ...reading, freshTokens: 7, outputTokens: 3 })
})

test('a runtime without the counts keeps the reading as before, and no zero is invented', () => {
  const minimal = parseSessionExecutionState({ ...idle, contextUsage: reading }).contextUsage

  expect(minimal).toEqual(reading)
  expect(Object.keys(minimal ?? {}).sort((a, b) => a.localeCompare(b))).toEqual([
    'limitTokens',
    'model',
    'usedTokens',
  ])
})

test('a broken count drops only that count, never the reading', () => {
  for (const bad of [-1, 1.5, '12', Number.NaN, Number.POSITIVE_INFINITY, null, 2 ** 53]) {
    expect(
      parseSessionExecutionState({
        ...idle,
        contextUsage: { ...reading, freshTokens: 5, cacheReadTokens: bad },
      }).contextUsage,
    ).toEqual({ ...reading, freshTokens: 5 })
  }
})

test('counts never survive without a valid window reading', () => {
  expect(
    parseSessionExecutionState({ ...idle, contextUsage: { ...detail, model: 'selected' } })
      .contextUsage,
  ).toBeUndefined()
  expect(
    parseSessionExecutionState({
      ...idle,
      phase: 'failed',
      contextUsage: { ...reading, ...detail },
    }).contextUsage,
  ).toBeUndefined()
})
