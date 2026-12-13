import assert from 'node:assert/strict'
import { test } from 'node:test'

import { passkeyPageUrl, readPasskeyAnswer } from './passkey-ceremony.ts'

test('the browser page gets the options in the fragment and a loopback return address', () => {
  const url = new URL(
    passkeyPageUrl('https://web.mexerica.app', {
      mode: 'create',
      options: { challenge: 'abc', rp: { id: 'mexerica.app' } },
      port: 51234,
      state: 'st4te',
    }),
  )
  const hash = new URLSearchParams(url.hash.slice(1))

  assert.equal(url.origin, 'https://web.mexerica.app')
  assert.equal(url.pathname, '/passkey')
  assert.equal(url.search, '')
  assert.equal(hash.get('mode'), 'create')
  assert.equal(hash.get('redirect'), 'http://127.0.0.1:51234/callback')
  assert.equal(hash.get('state'), 'st4te')
  assert.deepEqual(JSON.parse(Buffer.from(hash.get('options') ?? '', 'base64url').toString()), {
    challenge: 'abc',
    rp: { id: 'mexerica.app' },
  })
})

test('the answer comes back decoded', () => {
  const credential = Buffer.from(JSON.stringify({ id: 'cred' })).toString('base64url')

  assert.deepEqual(readPasskeyAnswer(credential), { id: 'cred' })
})

test('a missing answer reads as cancelled and a garbled one as unreadable', () => {
  assert.throws(() => readPasskeyAnswer(null), /passkey_cancelled/)
  assert.throws(() => readPasskeyAnswer(''), /passkey_cancelled/)
  assert.throws(() => readPasskeyAnswer('!!not-base64-json'), /passkey_unreadable/)
})
