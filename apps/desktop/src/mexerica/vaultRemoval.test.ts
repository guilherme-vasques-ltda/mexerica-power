import assert from 'node:assert/strict'
import { test } from 'node:test'

import { removalMessage } from './vaultRemoval.ts'

test('the message says which session ended, and never that the whole account signed out', () => {
  assert.equal(
    removalMessage({ thisDevice: true, sessionEnded: false }, 'Mac'),
    'This device left the Vault. You are still signed in to this account.',
  )
  assert.match(
    removalMessage({ thisDevice: false, sessionEnded: true }, 'Phone') ?? '',
    /^Phone left the Vault and its session was ended/,
  )
  assert.match(
    removalMessage({ thisDevice: false, sessionEnded: false }, 'Phone') ?? '',
    /its session was not ended/,
  )
  assert.equal(removalMessage({ thisDevice: false }, 'Phone'), null)
})
