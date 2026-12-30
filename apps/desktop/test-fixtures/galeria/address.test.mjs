// Copyright Guilherme Vasques Ltda. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { galleryUrl, parseAddress, SCENARIOS } from './address.ts'

test('links reproduce every scenario, theme and width', () => {
  for (const scenario of Object.keys(SCENARIOS)) {
    for (const theme of ['dark', 'light']) {
      for (const width of [360, 720]) {
        const original = { scenario, theme, width }
        const url = new URL(galleryUrl(original), 'http://127.0.0.1')

        assert.deepEqual(parseAddress(url.search), original)
      }
    }
  }
})

test('unrecognized values cannot become a scenario or alter the output address', () => {
  const defaults = parseAddress('')

  for (const scenario of ['__proto__', 'constructor', '/another/page', 'not-a-scenario']) {
    assert.deepEqual(
      parseAddress(`?scenario=${scenario}&theme=auto&width=10000&next=https%3A%2F%2Fexample.com`),
      defaults,
    )
  }
  assert.equal(galleryUrl(defaults), '/?scenario=approval-expired&theme=dark&width=360')
})
