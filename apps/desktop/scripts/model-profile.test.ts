// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import '../shared/mexerica/model-profile/proof.test.ts'
import '../shared/mexerica/model-profile/resolve-input.test.ts'
import '../shared/mexerica/model-profile/resolve.test.ts'
import '../shared/mexerica/model-profile/tools.test.ts'
import '../shared/mexerica/model-profile/variants/lookup.test.ts'
import '../shared/mexerica/model-profile/variants/matrix.test.ts'
import '../shared/mexerica/model-profile/withdrawal.test.ts'
import { scenario } from '../shared/mexerica/model-profile/fixtures.test-data.ts'
import { publishedProfile, resolveCapability } from '../shared/mexerica/model-profile/index.ts'

test('comparing a saved selection with current published evidence never rewrites it', () => {
  const selection = Object.freeze(['gpt-image-2.6-flare', 'gpt-6.2-sol', 'future-model'])
  const { scope, delivery } = scenario()
  const comparison = selection.map((model) => {
    const identity = { provider: 'openai', channel: 'responses', model, operation: 'chat' } as const

    return resolveCapability({
      identity,
      scope,
      delivery,
      now: '2026-12-21T00:00:00Z',
      profile: publishedProfile(identity),
    })
  })

  assert.deepEqual(
    comparison.map((item) => item.identity.model),
    selection,
  )
  assert.deepEqual(
    comparison.map((item) => item.reason),
    ['published-denied', 'account-unknown', 'publication-unknown'],
  )
})
