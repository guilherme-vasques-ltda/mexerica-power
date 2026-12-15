import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createAuthorizations } from './authorization.ts'

import type { FillBinding } from './authorization.ts'

const binding: FillBinding = {
  userId: 'u1',
  requester: 'turn-1',
  session: 's1',
  team: 't1',
  deviceId: 'd1',
  item: 'e1',
  revision: 3,
  tab: 7,
  document: 'doc-1',
  origin: 'https://login.example.com',
}

function setup() {
  let now = 1_000
  const auth = createAuthorizations({ now: () => now })

  return {
    auth,
    advance: (ms: number) => {
      now += ms
    },
  }
}

test('a token is 128 random bits and opens once for its exact binding', () => {
  const { auth } = setup()
  const token = auth.issue(binding)

  assert.equal(Buffer.from(token, 'base64url').length, 16)
  assert.notEqual(auth.issue({ ...binding, tab: 8 }), token)
  assert.equal(auth.consume(token, binding), true)
  assert.equal(auth.consume(token, binding), false)
})

test('every field of the binding must match', () => {
  for (const key of Object.keys(binding) as (keyof FillBinding)[]) {
    const { auth } = setup()
    const token = auth.issue(binding)
    const other = { ...binding, [key]: typeof binding[key] === 'number' ? 99 : 'other' }

    assert.equal(auth.consume(token, other), false, key)
    // A mismatch spends it too: no second try with the right binding.
    assert.equal(auth.consume(token, binding), false, key)
  }
})

test('expires after 60 seconds', () => {
  const { auth, advance } = setup()
  const token = auth.issue(binding)

  advance(60_000)
  assert.equal(auth.consume(token, binding), false)
  const fresh = auth.issue(binding)

  advance(59_999)
  assert.equal(auth.consume(fresh, binding), true)
})

test('revoked by tab, by session and all at once', () => {
  const { auth } = setup()
  const a = auth.issue(binding)
  const b = auth.issue({ ...binding, tab: 8 })
  const c = auth.issue({ ...binding, session: 's2', tab: 9 })

  auth.revoke((bound) => bound.tab === 7)
  assert.equal(auth.consume(a, binding), false)
  auth.revoke((bound) => bound.session === 's2')
  assert.equal(auth.consume(c, { ...binding, session: 's2', tab: 9 }), false)
  auth.revokeAll()
  assert.equal(auth.consume(b, { ...binding, tab: 8 }), false)
})

test('one operation per tab at a time, and one use per item and counter', () => {
  const { auth } = setup()
  const release = auth.claimTab(7)

  assert.ok(release)
  assert.equal(auth.claimTab(7), null)
  assert.ok(auth.claimTab(8))
  release()
  assert.ok(auth.claimTab(7))
  assert.equal(auth.spend('e1', 5n), true)
  assert.equal(auth.spend('e1', 5n), false)
  assert.equal(auth.spend('e1', 6n), true)
  assert.equal(auth.spend('e2', 5n), true)
})
