import assert from 'node:assert/strict'
import { test } from 'node:test'

import { issuedBy, signInFile, signIns } from './unnamed-sign-in.ts'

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

test('only the account the backend in use issued is active; the rest wait or are left alone', () => {
  const mine = { api: HERE, keychainAccount: 'mine', userInfo: user('u1') }
  const theirs = { api: OTHER, token: 'tok-theirs', userInfo: user('u2') }
  const old = { keychainAccount: 'old', userInfo: user('u1') }
  const oldToo = { token: 'tok-old', userInfo: user('u3') }

  const here = signIns({ ...mine, accounts: [theirs, old] }, HERE)

  assert.deepEqual(here.active, mine)
  assert.deepEqual(here.waiting, [theirs])
  assert.deepEqual(here.unnamed, [old])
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
  assert.deepEqual(elsewhere.unnamed, [old])

  // One saved with no backend is active nowhere, and never among the waiting.
  for (const api of [HERE, OTHER]) {
    const view = signIns({ ...oldToo, accounts: [old, theirs] }, api)

    assert.equal(view.active, null)
    assert.deepEqual(view.waiting, [theirs])
    assert.deepEqual(view.unnamed, [old, oldToo])
    assert.equal(view.parks, false)
  }
  assert.deepEqual(signIns(null, HERE).unnamed, [])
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
