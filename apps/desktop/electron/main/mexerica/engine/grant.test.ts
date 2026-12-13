import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'

import { managedTurn } from './grant.ts'

const credentials = () => ({ MEXERICA_AI_TOKEN: randomBytes(32).toString('hex') })
const metadata = (value: object) => ({ 'dev.openab/credentials': value })
const identity = { owner: 'demo', device: 'test', server: 'https://example.invalid' }

test('a permission belongs to one local identity, instance, conversation and turn', async () => {
  const first = credentials()
  const next = credentials()
  const grant = managedTurn(identity, 'instance', 'chat', metadata(first))

  for (const field of ['device', 'owner', 'server']) {
    assert.throws(() => grant.claim({ ...identity, [field]: 'other' }, 'instance', 'chat'))
  }
  assert.throws(() => grant.claim(identity, 'other', 'chat'))
  assert.throws(() => grant.claim(identity, 'instance', 'other'))
  const permission = grant.claim(identity, 'instance', 'chat')

  assert.throws(() => grant.claim(identity, 'instance', 'chat'))
  assert.equal(grant.refresh(next, first), false)
  assert.ok((await permission.token()) === first.MEXERICA_AI_TOKEN)
  assert.ok(grant.refresh(first, next))
  assert.ok((await permission.token()) === next.MEXERICA_AI_TOKEN)
  assert.equal(grant.refresh(next, {}), false)
  assert.ok(permission.signal.aborted)
  assert.equal(await permission.token(), null)
  assert.equal(grant.refresh({}, first), false)
})

test('other session credentials do not substitute for the turn permission', () => {
  const grant = managedTurn(identity, 'i', 'c', metadata({ NUPHOS_TOKEN: 'demo' }))

  assert.throws(() => grant.claim(identity, 'i', 'c'))
})
