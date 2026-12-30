// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { isExecutionPage } from './browser-execution.ts'

/** The native helpers answer the same list. */
const cases = JSON.parse(
  readFileSync(
    new URL('../../../../local-runtime/mexerica/skyberga-execution-pages.json', import.meta.url),
    'utf8',
  ),
) as [boolean, string][]

test('an address is read the same way however its path or loopback host is written', () => {
  const wrong = cases.filter(([expected, url]) => isExecutionPage(url) !== expected)

  assert.deepEqual(wrong, [])
})
