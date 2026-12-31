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

test('a very long address is answered at once', () => {
  const fill = (piece: string) => piece.repeat(Math.ceil((256 * 1024) / piece.length))
  const steps = `http://localhost/lab/workspaces/${fill('a/tree/')}`
  const escapes = `http://localhost/lab/tree/${fill('%2F%2F//%41/%2e/a/%2E%2E/')}`
  const started = performance.now()

  assert.equal(isExecutionPage(steps), false)
  assert.equal(isExecutionPage(`${steps}demo.ipynb`), true)
  assert.equal(isExecutionPage(`${escapes}x`), false)
  assert.equal(isExecutionPage(`${escapes}demo.ipynb`), true)
  assert.ok(performance.now() - started < 2000)
})
