import assert from 'node:assert/strict'
import { test } from 'node:test'

import { passkeyFailureText } from './passkeyFailure.ts'

const ipc = (code: string) =>
  new Error(`Error invoking remote method 'atlas:addPasskey': Error: ${code}`)

test('each way the browser step ends has its own sentence', () => {
  assert.equal(
    passkeyFailureText(ipc('passkey_cancelled')),
    'The browser did not finish the passkey. Try again.',
  )
  assert.equal(
    passkeyFailureText(ipc('passkey_unreadable')),
    'The browser did not finish the passkey. Try again.',
  )
  assert.equal(
    passkeyFailureText(ipc('passkey_timeout')),
    'The browser took too long to answer. Try again.',
  )
  assert.equal(
    passkeyFailureText(ipc('passkey_unavailable')),
    'Passkeys are not available in this app yet.',
  )
})

test('anything else is left to the usual error toast', () => {
  assert.equal(passkeyFailureText(new Error('fetch failed')), undefined)
  assert.equal(passkeyFailureText(undefined), undefined)
})
