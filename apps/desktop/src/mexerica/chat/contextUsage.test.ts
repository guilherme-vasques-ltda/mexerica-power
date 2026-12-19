import assert from 'node:assert/strict'
import test from 'node:test'

import { publishRuntimeStates, runtimeStateOf } from '../../lib/agentRuntimeStates.ts'

import { contextUsageIsPartial, contextUsageRows, currentContextUsage } from './contextUsage.ts'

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

const detail = {
  freshTokens: 1200,
  cacheReadTokens: 48000,
  cacheWriteTokens: 900,
  outputTokens: 640,
}
const ids = (rows: { id: string }[]) => rows.map((row) => row.id)

test('a full reading lists the total and every count, in order', () => {
  assert.deepEqual(contextUsageRows({ usedTokens: 716, limitTokens: 1000, ...detail }, 'en'), [
    { id: 'total', value: '716' },
    { id: 'freshTokens', value: '1,200' },
    { id: 'cacheReadTokens', value: '48,000' },
    { id: 'cacheWriteTokens', value: '900' },
    { id: 'outputTokens', value: '640' },
  ])
})

test('a partial reading, or a provider without reuse, shows only what was reported', () => {
  const noReuse = { usedTokens: 716, limitTokens: 1000, freshTokens: 700, outputTokens: 16 }

  assert.deepEqual(ids(contextUsageRows(noReuse, 'en')), ['total', 'freshTokens', 'outputTokens'])
  assert.deepEqual(
    ids(contextUsageRows({ usedTokens: 1, limitTokens: 2, cacheReadTokens: 0 }, 'en')),
    ['total', 'cacheReadTokens'],
  )
  for (const bad of [-1, 1.5, Number.NaN, '12', null])
    assert.deepEqual(
      ids(contextUsageRows({ usedTokens: 1, limitTokens: 2, outputTokens: bad as never }, 'en')),
      ['total'],
    )
})

test('the detail is partial only when some, but not all, of the counts came', () => {
  assert.equal(contextUsageIsPartial({ usedTokens: 716, limitTokens: 1000, ...detail }), false)
  assert.equal(contextUsageIsPartial({ usedTokens: 716, limitTokens: 1000 }), false)
  assert.equal(
    contextUsageIsPartial({
      usedTokens: 716,
      limitTokens: 1000,
      freshTokens: 700,
      outputTokens: 16,
    }),
    true,
  )
  assert.equal(
    contextUsageIsPartial({ ...detail, usedTokens: 716, limitTokens: 1000, outputTokens: -1 }),
    true,
  )
})

test('an older server sends only the window: the detail is the total, as before', () => {
  assert.deepEqual(contextUsageRows(usage, 'en'), [{ id: 'total', value: '716' }])
  assert.deepEqual(currentContextUsage(idle, config), usage)
})

test('the counts a newer server adds never change the reading an older app checks', () => {
  const newer = { ...usage, ...detail, somethingLater: 1 }
  const reading = currentContextUsage({ ...idle, contextUsage: newer }, config)

  assert.equal(reading?.usedTokens, 716)
  assert.equal(reading?.limitTokens, 1000)
  assert.equal(reading?.model, 'selected')
})

test('large numbers follow the language of the app', () => {
  const big = { usedTokens: 1234567, limitTokens: 2000000, cacheReadTokens: 1048576 }

  assert.deepEqual(contextUsageRows(big, 'pt-BR'), [
    { id: 'total', value: '1.234.567' },
    { id: 'cacheReadTokens', value: '1.048.576' },
  ])
  assert.equal(contextUsageRows(big, 'en')[0]?.value, '1,234,567')
  assert.equal(contextUsageRows(big, 'fr')[1]?.value, (1048576).toLocaleString('fr'))
  assert.notEqual(contextUsageRows(big, 'fr')[1]?.value, '1,048,576')
})
