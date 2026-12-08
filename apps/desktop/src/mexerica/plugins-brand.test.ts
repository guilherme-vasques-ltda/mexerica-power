// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { buildAtlasError } from '../../electron/atlas/error.ts'
import { parseAtlasError } from '../api/errors.ts'
import { t } from '../i18n/index.ts'
import { loadAllLocalesForTest } from '../i18n/loadAllLocalesForTest.ts'

import { PLUGINS_BRAND_NAME, brandText } from './brand.ts'
import { parseCatalogConnection, parseCatalogPage } from './composio/contract.ts'

const MESSAGES = loadAllLocalesForTest()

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

test('the Desktop brands default connection labels but not a name or account chosen by the user', () => {
  const old = {
    id: 'fixture',
    toolkit: 'fixture',
    serviceName: 'Composio',
    status: 'active',
    displayName: 'Composio 2',
    name: null,
    number: 2,
  }

  assert.deepEqual(parseCatalogConnection(old), {
    ...old,
    serviceName: PLUGINS_BRAND_NAME,
    displayName: `${PLUGINS_BRAND_NAME} 2`,
  })
  assert.equal(
    parseCatalogConnection({ ...old, serviceName: 'Current service name' })?.displayName,
    `${PLUGINS_BRAND_NAME} 2`,
  )
  assert.equal(parseCatalogConnection({ ...old, name: 'Composio 2' })?.displayName, 'Composio 2')
  assert.equal(
    parseCatalogConnection({ ...old, number: null, identity: 'Composio 2' })?.displayName,
    'Composio 2',
  )
  assert.equal(
    parseCatalogConnection({ ...old, displayName: '', number: null })?.displayName,
    PLUGINS_BRAND_NAME,
  )
})
