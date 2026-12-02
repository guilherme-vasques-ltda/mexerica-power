import assert from 'node:assert/strict'
import { test } from 'node:test'

import { issuedBy, signInFile, signIns, validBackend } from './unnamed-sign-in.ts'

const HERE = 'https://api.mexerica.app'
const OTHER = 'https://nuphos.example.com'
const user = (id: string) => ({ id, name: id, email: `${id}@example.com`, username: id })

test('a sign-in belongs to the backend saved with it: same scheme, host and effective port', () => {
  const account = { api: HERE, token: 'tok' }

  assert.equal(issuedBy(account, HERE), true)
  assert.equal(issuedBy(account, ' https://API.Mexerica.App:443/ '), true)
  assert.equal(issuedBy(account, 'http://api.mexerica.app'), false)
  assert.equal(issuedBy(account, 'https://api.mexerica.app:8443'), false)
  assert.equal(issuedBy(account, 'https://api.mexerica.app.'), false)
  assert.equal(issuedBy(account, 'https://api.mexerica.app.example.com'), false)
  assert.equal(issuedBy(account, 'https://mexerica.app'), false)
  assert.equal(
    issuedBy({ api: 'http://localhost:3718', token: 'tok' }, 'http://127.0.0.1:3718'),
    true,
  )
  assert.equal(
    issuedBy({ api: 'http://localhost:3718', token: 'tok' }, 'http://127.0.0.1:3719'),
    false,
  )
})

test('a sign-in saved with no backend belongs to none, the built-in one included', () => {
  for (const api of [HERE, OTHER, 'http://127.0.0.1:3718', '']) {
    assert.equal(issuedBy({ token: 'tok' }, api), false)
    assert.equal(issuedBy({ api: '  ', keychainAccount: 'item' }, api), false)
  }
})

test('a backend that is blank or not an http(s) URL is no backend', () => {
  const none = ['', '  ', 'api.mexerica.app', 'localhost:3718', 'ftp://a.example.com']

  for (const api of [...none, 'file:///etc/hosts', 'https://', 42 as unknown as string]) {
    const saved = { api, token: 'tok-old', keychainAccount: 'old-item', userInfo: user('u1') }

    assert.equal(validBackend(api), false, String(api))
    // Sent nowhere: not to what it names, not to the built-in backend.
    for (const backend of [api, HERE]) assert.equal(issuedBy(saved, backend), false, String(api))
    // Active nowhere and never among the waiting, at the top or in the list;
    // a write keeps it as it is, with the keychain item it names.
    for (const file of [saved, { api: HERE, token: 'tok', accounts: [saved] }]) {
      const view = signIns(file, HERE)

      assert.notEqual(view.active, saved, String(api))
      assert.deepEqual(view.waiting, [], String(api))
      assert.deepEqual(view.setAside, [saved], String(api))
      assert.equal(view.holds('old-item'), true, String(api))
    }
  }
  for (const api of [
    'https://a.example.com',
    ' http://localhost:3718/ ',
    'HTTPS://A.example.com:8443',
  ])
    assert.equal(validBackend(api), true, api)
})

test('an account that names the keychain item of a sign-in saved with no backend is set aside too', () => {
  const alex = { api: HERE, keychainAccount: 'shared', userInfo: user('u1') }
  const kim = { api: OTHER, keychainAccount: 'shared-2', userInfo: user('u2') }
  const sam = { api: OTHER, keychainAccount: 'own', userInfo: user('u3') }
  const old = { keychainAccount: 'shared' }
  const blank = { api: '', keychainAccount: 'shared-2' }

  // Active (`alex`) or waiting (`kim`), on the backend that issued it or another.
  for (const api of [HERE, OTHER]) {
    const view = signIns({ ...alex, accounts: [kim, old, sam, blank] }, api)

    assert.equal(view.active, null)
    assert.deepEqual(view.waiting, [sam])
    assert.equal(view.parks, false)
    assert.deepEqual(view.setAside, [kim, old, blank, alex])
  }
  // An item two accounts that name their backends share is theirs to use.
  const both = signIns({ ...alex, accounts: [{ ...sam, keychainAccount: 'shared' }] }, HERE)

  assert.deepEqual(both.active, alex)
  assert.equal(both.waiting.length, 1)
  assert.deepEqual(both.setAside, [])
})

test('a new sign-in takes the next keychain item that no set-aside sign-in names', () => {
  const key = `u1@${HERE}`
  const view = (items: string[]) =>
    signIns({ accounts: items.map((keychainAccount) => ({ keychainAccount })) }, HERE)

  assert.equal(view([]).itemFor(key), key)
  assert.equal(view(['another']).itemFor(key), key)
  assert.equal(view([key]).itemFor(key), `${key}#2`)
  assert.equal(view([key, `${key}#2`]).itemFor(key), `${key}#3`)
  // Only a sign-in saved with no backend holds an item back.
  assert.equal(signIns({ api: OTHER, keychainAccount: key }, HERE).itemFor(key), key)
})

test('only the account the backend in use issued is active; the rest wait or are left alone', () => {
  const mine = { api: HERE, keychainAccount: 'mine', userInfo: user('u1') }
  const theirs = { api: OTHER, token: 'tok-theirs', userInfo: user('u2') }
  const old = { keychainAccount: 'old', userInfo: user('u1') }
  const oldToo = { token: 'tok-old', userInfo: user('u3') }

  const here = signIns({ ...mine, accounts: [theirs, old] }, HERE)

  assert.deepEqual(here.active, mine)
  assert.deepEqual(here.waiting, [theirs])
  assert.deepEqual(here.setAside, [old])
  assert.equal(here.parks, false)
  assert.equal(here.holds('old'), true)
  assert.equal(here.holds('mine'), false)
  assert.equal(here.holds(undefined), false)

  // On another backend the file's active account only waits.
  const elsewhere = signIns({ ...mine, accounts: [theirs, old] }, OTHER)

  assert.equal(elsewhere.active, null)
  assert.deepEqual(
    elsewhere.waiting.map((a) => a.api),
    [OTHER, HERE],
  )
  assert.equal(elsewhere.parks, true)
  assert.deepEqual(elsewhere.setAside, [old])

  // One saved with no backend is active nowhere, and never among the waiting.
  for (const api of [HERE, OTHER]) {
    const view = signIns({ ...oldToo, accounts: [old, theirs] }, api)

    assert.equal(view.active, null)
    assert.deepEqual(view.waiting, [theirs])
    assert.deepEqual(view.setAside, [old, oldToo])
    assert.equal(view.parks, false)
  }
  assert.deepEqual(signIns(null, HERE).setAside, [])
})

test('a written file keeps the sign-ins saved with no backend as they were, in the list', () => {
  const active = { api: HERE, keychainAccount: 'mine', userInfo: user('u1') }
  const waiting = { api: OTHER, token: 'tok-theirs', userInfo: user('u2') }
  const old = { keychainAccount: 'old', userInfo: user('u1') }

  assert.deepEqual(signInFile(active, [waiting], [old]), { ...active, accounts: [waiting, old] })
  assert.deepEqual(signInFile(null, [], [old]), { accounts: [old] })
  assert.deepEqual(signInFile(null, [], []), {})
  assert.deepEqual(signInFile(active, [], []), active)
})
