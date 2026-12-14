import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'

import { generateDeviceKey } from '../../vault/crypto.ts'

import { possessionTrial } from './possession.ts'

const scope = {
  userId: 'owner',
  teamId: 'team',
  deviceId: 'device',
  botId: 'bot',
  sessionId: 'bot',
  requestId: 'card',
  grantId: 'grant',
  serverId: 'server',
  revision: 'r1',
  resource: 'https://example.com/mcp',
  profile: 'page-v1',
  executionId: 'turn',
  actionHash: createHash('sha256').update('confirmed body').digest('hex'),
}

function fixture() {
  const app = Symbol('private app session')
  const key = generateDeviceKey()
  const signal = new AbortController()
  let now = 100
  const challenge = possessionTrial(scope, key.publicKey, app, signal.signal, () => now)
  const device = { app, scope, privateKey: key.privateKey, confirmedKey: key.publicKey }

  return {
    device,
    challenge,
    signal,
    expire: () => {
      now += 30_001
    },
  }
}

test('a confirmed app holds the matching local key and can answer exactly once', async () => {
  const { device, challenge } = fixture()
  let confirmations = 0
  const answer = () =>
    challenge.answer(device, async () => {
      confirmations++

      return true
    })

  assert.deepEqual(await Promise.all([answer(), answer()]), [true, false])
  assert.equal(confirmations, 1)
  assert.equal(await answer(), false)
  assert.equal(JSON.stringify(challenge).includes('privateKey'), false)
})

test('a different person, key, session, execution or body never inherits confirmation', async () => {
  for (const change of [
    { userId: 'other' },
    { teamId: 'other' },
    { deviceId: 'other' },
    { sessionId: 'other' },
    { botId: 'other' },
    { requestId: 'other' },
    { grantId: 'other' },
    { revision: 'other' },
    { resource: 'https://example.com/changed' },
    { profile: 'page-v2' },
    { executionId: 'different' },
    { actionHash: 'b'.repeat(64) },
  ]) {
    const { device, challenge } = fixture()

    assert.equal(
      await challenge.answer({ ...device, scope: { ...scope, ...change } }, () =>
        Promise.resolve(true),
      ),
      false,
    )
  }
  for (const change of [
    { app: Symbol('runtime') },
    { privateKey: generateDeviceKey().privateKey },
    { confirmedKey: generateDeviceKey().publicKey },
  ]) {
    const { device, challenge } = fixture()
    let prompted = false

    assert.equal(
      await challenge.answer({ ...device, ...change }, async () => {
        prompted = true

        return true
      }),
      false,
    )
    assert.equal(prompted, false)
  }
})

test('lock, sign-out, deadline and lack of a human confirmation fail closed', async () => {
  for (const kind of ['lock', 'sign-out', 'deadline', 'decline', 'error']) {
    const { device, challenge, signal, expire } = fixture()
    const ok = await challenge.answer(device, async () => {
      if (kind === 'deadline') expire()
      if (kind === 'lock' || kind === 'sign-out') signal.abort()
      if (kind === 'error') throw new Error('canceled')

      return kind !== 'decline'
    })

    assert.equal(ok, false)
    assert.equal(await challenge.answer(device, () => Promise.resolve(true)), false)
  }
})
