import assert from 'node:assert/strict'
import { test } from 'node:test'

import { requireComplete, verifyInstalled } from './verify-installed.mjs'

test('the installed workspace gate never accepts absent resources or skipped checks', async () => {
  await assert.rejects(verifyInstalled({}), /installed resources/u)
  await assert.rejects(verifyInstalled({ resources: '/app' }), /search archives/u)
  for (const result of [
    { tests: 0, passed: 0 },
    { tests: 8, passed: 7, skipped: 1 },
    { tests: 8, passed: 7, failed: 1 },
    { tests: 8, passed: 7, cancelled: 1 },
  ])
    assert.throws(() => requireComplete(result))
  assert.doesNotThrow(() => requireComplete({ tests: 8, passed: 8 }))
})
