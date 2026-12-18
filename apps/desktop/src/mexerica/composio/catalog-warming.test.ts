import assert from 'node:assert/strict'
import { test } from 'node:test'

import { warmingRetry } from './catalog-warming.ts'

const atlas = (code: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message: 'x', code })}`)

test('a warming catalog is asked again every 10 seconds for 3 minutes', () => {
  const warming = atlas('composio_catalog_warming')

  assert.equal(warmingRetry.retry(0, warming), true)
  assert.equal(warmingRetry.retry(17, warming), true)
  assert.equal(warmingRetry.retry(18, warming), false)
  assert.equal(warmingRetry.retryDelay(5, warming), 10_000)
})

test('any other answer keeps the usual retry', () => {
  const refused = atlas('composio_catalog_unavailable')

  assert.equal(warmingRetry.retry(0, refused), false)
  assert.equal(warmingRetry.retry(0, new Error('network down')), true)
  assert.equal(warmingRetry.retry(1, new Error('network down')), false)
  assert.equal(warmingRetry.retryDelay(1, refused), 2000)
})
