// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseBotTemplateUrl } from './bot-template-deeplink.ts'

test('reads a pinned template selection without authenticated bindings', () => {
  assert.deepEqual(parseBotTemplateUrl('mexerica://bot-template?id=nuphos-guide&version=1.0.0'), {
    id: 'nuphos-guide',
    version: '1.0.0',
  })
})
test('rejects ambiguous or untrusted links', () => {
  for (const value of [
    'https://bot-template?id=nuphos-guide&version=1.0.0',
    'mexerica://evil@bot-template?id=nuphos-guide&version=1.0.0',
    'mexerica://bot-template/other?id=nuphos-guide&version=1.0.0',
    'mexerica://bot-template?id=nuphos-guide&id=other&version=1.0.0',
    'mexerica://bot-template?id=../secret&version=1.0.0',
    'mexerica://bot-template?id=nuphos-guide&version=latest',
    'mexerica://bot-template?id=nuphos-guide&version=1.0.0&url=https://evil.test',
  ])
    assert.equal(parseBotTemplateUrl(value), null, value)
})
