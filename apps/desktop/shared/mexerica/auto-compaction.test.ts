import assert from 'node:assert/strict'
import test from 'node:test'

import {
  DEFAULT_AUTO_COMPACTION,
  fetchAutoCompaction,
  parseAutoCompaction,
} from './auto-compaction.ts'

test('an older server is never asked for the new team setting', async () => {
  const requests: string[] = []

  assert.equal(
    await fetchAutoCompaction('team', async (path) => {
      requests.push(path)

      return { equivalentFallbackModels: 1 }
    }),
    null,
  )
  assert.deepEqual(requests, ['/agent/bots/capabilities'])
})

test('the advertised contract reads team settings and accepts the default and both endpoints', async () => {
  const requests: string[] = []
  const read = async (path: string) => {
    requests.push(path)

    return path.endsWith('capabilities') ? { autoCompaction: 1 } : DEFAULT_AUTO_COMPACTION
  }

  assert.deepEqual(await fetchAutoCompaction('team/example', read), {
    enabled: true,
    compactAtTokens: 300_000,
  })
  assert.deepEqual(requests, ['/agent/bots/capabilities', '/teams/team%2Fexample/auto-compaction'])
  for (const compactAtTokens of [80_000, 1_000_000])
    assert.ok(parseAutoCompaction({ enabled: false, compactAtTokens }))
  for (const compactAtTokens of [90_000, -1, 1_020_000, NaN, '300000'])
    assert.equal(parseAutoCompaction({ enabled: false, compactAtTokens }), null)
})

test('reads the price step and ignores a malformed one', async () => {
  const requests: string[] = []
  const priceStep = { above: 272_000, compactAt: 240_000 }
  const served = { ...DEFAULT_AUTO_COMPACTION, automatic: true, priceStep }

  assert.deepEqual(
    await fetchAutoCompaction(
      'team',
      async (path) => {
        requests.push(path)

        return path.endsWith('capabilities') ? { autoCompaction: 1 } : served
      },
      'openai/gpt-6.2-sol',
    ),
    served,
  )
  assert.equal(requests[1], '/teams/team/auto-compaction?model=openai%2Fgpt-6.2-sol')
  const inclusive = { ...served, priceStep: { ...priceStep, inclusive: true } }

  assert.deepEqual(parseAutoCompaction(inclusive), inclusive)
  for (const bad of [null, 'x', { above: 272_000 }, { above: -1, compactAt: 1.5 }])
    assert.deepEqual(
      parseAutoCompaction({ ...served, automatic: 'yes', priceStep: bad }),
      DEFAULT_AUTO_COMPACTION,
    )
})
