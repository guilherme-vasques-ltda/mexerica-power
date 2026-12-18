// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { allowedWebUrl } from '../../../mexerica/cua-browser-policy.ts'
import { registerOwnOrigins } from '../../../mexerica/own-desktop.ts'

import { requestedPolicy } from './pairing.ts'

test('the Chrome profile never pairs for, nor reaches, a page the app serves', () => {
  registerOwnOrigins(() => ['https://api.example.test'])
  try {
    assert.equal(requestedPolicy(['https://api.example.test']), undefined)
    assert.equal(
      requestedPolicy(['https://news.example.org', 'https://api.example.test']),
      undefined,
    )
    const policy = requestedPolicy(['https://news.example.org'])

    assert.ok(policy)
    assert.deepEqual(policy.blockedOrigins, ['https://api.example.test'])
    assert.equal(allowedWebUrl(policy, 'https://api.example.test/device-approval'), undefined)
    assert.ok(allowedWebUrl(policy, 'https://news.example.org/today'))
  } finally {
    registerOwnOrigins(() => [])
  }
})
