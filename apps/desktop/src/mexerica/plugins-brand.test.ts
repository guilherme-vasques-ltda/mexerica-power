import assert from 'node:assert/strict'
import test from 'node:test'

import { buildAtlasError } from '../../electron/atlas/error.ts'
import { parseAtlasError } from '../api/errors.ts'
import { MESSAGES, t } from '../i18n/index.ts'
import { PLUGINS_BRAND_NAME, brandText } from './brand.ts'
import { parseCatalogPage } from './composio/contract.ts'

test('the English message and each translated connector label display the same brand', () => {
  const labels = Object.values(MESSAGES).flatMap((messages) =>
    Object.entries(messages).filter(([key]) => /\bComposio\b/u.test(key)),
  )

  assert.ok(labels.length > 0)
  for (const [key, translation] of labels) {
    assert.ok(t(key).includes(PLUGINS_BRAND_NAME))
    assert.ok(brandText(translation).includes(PLUGINS_BRAND_NAME))
    assert.doesNotMatch(brandText(translation), /\bComposio\b/u)
  }
})

test('the Desktop brands errors from older servers without changing their code or details', () => {
  const details = { route: '/teams/fixture/composio/execute' }
  const error = buildAtlasError('Composio is unavailable', 'composio_request_failed', details)

  assert.deepEqual(parseAtlasError(error), {
    message: `${PLUGINS_BRAND_NAME} is unavailable`,
    code: 'composio_request_failed',
    details,
  })
})

test('the Desktop accepts an older catalog response with the same authentication state', () => {
  const row = {
    slug: 'fixture',
    name: 'Fixture',
    description: 'Search through Composio',
    authState: 'composio_managed',
    logoUrl: null,
  }

  assert.deepEqual(parseCatalogPage({ items: [row], nextCursor: 'opaque' }), {
    items: [{ ...row, description: `Search through ${PLUGINS_BRAND_NAME}` }],
    nextCursor: 'opaque',
  })
})
