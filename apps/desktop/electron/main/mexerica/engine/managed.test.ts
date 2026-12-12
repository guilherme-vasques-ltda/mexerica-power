import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'

import { ROUTES } from '../ai-gateway-relay.ts'

import { engineManaged } from './managed.ts'

import type { MexericaAiAccount } from '../ai-gateway-config.ts'

const model = 'local-demo'
const fresh = () => randomBytes(32).toString('hex')

function setup() {
  const identity = { owner: 'owner', device: 'device', server: 'https://example.invalid/api' }
  const session = new AbortController()
  const account: MexericaAiAccount & { signal: AbortSignal } = {
    userId: identity.owner,
    api: identity.server,
    token: fresh(),
    signal: session.signal,
  }
  const offer = { version: 1, models: [model] }
  const requests: AbortSignal[] = []
  const managed = engineManaged(
    () => account,
    (url, init) => {
      assert.equal(url, `${identity.server}/mexerica-ai/capabilities`)
      assert.ok(new Headers(init?.headers).get('authorization') === `Bearer ${account.token}`)
      assert.equal(init?.redirect, 'error')
      assert.ok(init.signal)
      requests.push(init.signal)

      return Promise.resolve(Response.json({ mexericaAi: offer }))
    },
  )
  const turn = new AbortController()
  const grant = { signal: turn.signal, token: () => Promise.resolve(fresh()) }

  return { identity, session, account, offer, requests, managed, turn, grant }
}

test('the account checks the offer and each chat request uses a fresh turn grant', async () => {
  const { identity, account, requests, managed, grant } = setup()
  const route = await managed.resolve(identity, model)

  assert.equal(route.protocol, 'openai-chat')
  assert.equal(route.model, model)
  assert.equal(
    `${route.baseUrl}/chat/completions`,
    identity.server + ROUTES.get('POST /v1/chat/completions'),
  )
  let current = fresh()

  grant.token = () => Promise.resolve(current)
  assert.ok((await route.key(grant)) === current)
  current = fresh()
  assert.ok((await route.key(grant)) === current)
  assert.equal(requests.length, 3)
  assert.ok(account.token && !JSON.stringify(route).includes(account.token))
  assert.ok(!JSON.stringify(route).includes(current))
})

test('a different server, another owner or a signed-out account cannot request an offer', async () => {
  const { identity, account, requests, managed } = setup()

  await assert.rejects(managed.resolve({ ...identity, server: 'https://other.invalid' }, model))
  await assert.rejects(managed.resolve({ ...identity, owner: 'other' }, model))
  account.token = null
  await assert.rejects(managed.resolve(identity, model))
  assert.equal(requests.length, 0)
})

test('an absent or withdrawn offer stops the turn before reading the grant', async (t) => {
  const { identity, managed, grant, offer } = setup()
  const read = t.mock.method(grant, 'token')

  await assert.rejects(managed.resolve(identity, 'absent'))
  const route = await managed.resolve(identity, model)

  offer.models = ['another']
  assert.equal(await route.key(grant), null)
  offer.models = [model]
  offer.version = 2
  assert.equal(await route.key(grant), null)
  assert.equal(read.mock.callCount(), 0)
})

test('expired, malformed and account credentials never authorize a chat', async () => {
  const { identity, managed, grant, account } = setup()
  const route = await managed.resolve(identity, model)

  for (const token of [null, '', 'not valid', account.token]) {
    assert.equal(await route.key({ ...grant, token: () => Promise.resolve(token) }), null)
  }
  assert.equal(
    await route.key({ ...grant, token: () => Promise.reject(new Error('expired')) }),
    null,
  )
})

test('aborting the turn cancels a pending offer and prevents later credential reads', async (t) => {
  const { identity, managed, grant, turn, requests } = setup()
  const route = await managed.resolve(identity, model)
  const read = t.mock.method(grant, 'token')
  const pending = route.key(grant)

  turn.abort()
  assert.ok(requests[1]?.aborted)
  assert.equal(await pending, null)
  assert.equal(await route.key(grant), null)
  assert.equal(read.mock.callCount(), 0)
  assert.equal(requests.length, 2)
})

test('changing the account, device or turn during a grant read discards the result', async () => {
  for (const change of ['session', 'token', 'device', 'turn']) {
    const { identity, account, session, managed, grant, turn } = setup()
    const route = await managed.resolve(identity, model)

    grant.token = () => {
      if (change === 'session') session.abort()
      if (change === 'token') account.token = fresh()
      if (change === 'device') identity.device = 'other'
      if (change === 'turn') turn.abort()

      return Promise.resolve(fresh())
    }
    assert.equal(await route.key(grant), null)
  }
})
