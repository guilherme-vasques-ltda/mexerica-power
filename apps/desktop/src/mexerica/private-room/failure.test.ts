import assert from 'node:assert/strict'
import { test } from 'node:test'

import { privateFailureText } from './failure.ts'

test('every incognito failure is one plain sentence, never the server text', () => {
  const codes = [
    'private_no_vault_device',
    'private_keys_unreadable',
    'private_no_host',
    'private_bot_unavailable',
    'private_host_changed',
    'private_unavailable',
    'private_room_full',
  ]
  const texts = codes.map(privateFailureText)

  assert.equal(new Set(texts).size, codes.length)
  for (const code of ['not_found', 'private_failed', undefined])
    assert.equal(
      privateFailureText(code),
      'Incognito did not work this time. Check your connection and try again.',
    )
  for (const text of texts) assert.doesNotMatch(text, /Room not found|__ATLAS|mexerica:/)
  assert.match(
    privateFailureText('private_no_vault_device'),
    /Settings › Privacy and security › Vault/,
  )
  assert.doesNotMatch(privateFailureText('private_no_host'), /add it|is offline|Settings › Vault/)
})
