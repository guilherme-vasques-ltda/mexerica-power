// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { cliSessionToken, hostOwner } from './cli-host-session.ts'

const API = 'https://api.nuphos.ai'
const OTHER = 'https://nuphos.example.com'
const launch = { token: 'nup_launch', keychainAccount: `u1@${API}` }
const none = { token: null, keychainAccount: undefined }

test('a device-login token in cli.yaml is the session, though it is not a JWT', () => {
  assert.equal(cliSessionToken({ api: API, token: 'nup_saved' }, launch, API), 'nup_saved')
  assert.equal(cliSessionToken({ api: `${API}/`, token: 'nup_saved' }, none, API), 'nup_saved')
})

test('a token in cli.yaml is the session only on the backend saved with it', () => {
  // Saved with no backend, or with one that is blank or not an http(s) URL: none.
  for (const api of [undefined, '', '  ', 'api.nuphos.ai', 'ftp://api.nuphos.ai']) {
    for (const backend of [API, OTHER, api ?? ''])
      assert.equal(cliSessionToken({ api, token: 'nup_saved' }, none, backend), null, String(api))
  }
  // Saved with another backend than the one in use.
  assert.equal(cliSessionToken({ api: OTHER, token: 'nup_saved' }, none, API), null)
  assert.equal(
    cliSessionToken({ api: 'http://api.nuphos.ai', token: 'nup_saved' }, none, API),
    null,
  )
  // Set aside by the CLI: its keychain item is one a sign-in with no backend names.
  const shared = { api: API, token: 'nup_saved', keychainAccount: 'shared' }

  assert.equal(
    cliSessionToken({ ...shared, accounts: [{ keychainAccount: 'shared' }] }, none, API),
    null,
  )
  // Not a sign-in file at all.
  for (const file of [
    'nup_saved',
    { token: 'nup_saved', api: API, accounts: 7 },
    { accounts: [null] },
  ])
    assert.equal(cliSessionToken(file as never, none, API), null)
})

test('the launch token is the session while cli.yaml names its keychain item', () => {
  const named = { api: API, keychainAccount: launch.keychainAccount }

  assert.equal(cliSessionToken(named, launch, API), 'nup_launch')
  // Signed out, or signed in as someone else since: not any more.
  assert.equal(cliSessionToken({}, launch, API), null)
  assert.equal(cliSessionToken({ api: API, keychainAccount: `u2@${API}` }, launch, API), null)
  assert.equal(cliSessionToken(null, launch, API), null)
})

test('the owner comes from /auth/me, and an agent token is refused', () => {
  assert.deepEqual(hostOwner({ id: 'u1', cliToken: { kind: 'personal' } }), { userId: 'u1' })
  assert.deepEqual(hostOwner({ id: 'u1' }), { userId: 'u1' })
  assert.match(
    (hostOwner({ id: 'u1', cliToken: { kind: 'agent' } }) as { error: string }).error,
    /agent token/,
  )
  assert.match((hostOwner(null) as { error: string }).error, /Not signed in/)
})
