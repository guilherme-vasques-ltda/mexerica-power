import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync, readdirSync, unlinkSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { agentsInTurn } from '../../local-runtime/runtime-turn.ts'

import { config, setup } from './test-host.ts'
import { connect, message, metadata } from './test-transport.ts'

import type { Offer } from './vps-vault.ts'
import type { TestContext } from 'node:test'

const { vpsEngine } = await import('./vps.ts')
const { vpsLease } = await import('./vps-lease.ts')
const { checkedOffer } = await import('./vps-vault.ts')
const offer = { ...config, kind: 'card' as const, revision: 'a'.repeat(64) }
const vault = { kind: 'vault' as const, managed: false, model: config.model }

function installed(t: TestContext) {
  const { identity, root, file } = setup(t)
  const state: { available: boolean; current: boolean; offer: Offer } = {
    available: true,
    current: true,
    offer,
  }
  const start = () => {
    const engine = vpsEngine({
      file,
      root,
      identity,
      current: () => state.current,
      notify: () => {},
      read: async () => {
        if (!state.available) throw new Error('Unavailable')

        return state.offer
      },
    })

    t.after(() => engine.close())

    return engine
  }

  return { root, start, state }
}

test('restarting keeps the same target through key rotation, but not a provider or owner change', async (t) => {
  const { start, state } = installed(t)
  let host = start()

  await host.refresh()
  const id = host.status().mexericaEngine?.profiles[0]?.instanceId

  assert.ok(id)
  state.available = false
  await host.refresh()
  assert.deepEqual(host.status(), {})
  assert.equal(host.open('transport', id), null)
  host.close()
  host = start()
  await host.refresh()
  assert.deepEqual(host.status(), {})
  state.available = true
  state.offer = { ...offer, revision: 'b'.repeat(64) }
  await host.refresh()
  assert.equal(host.status().mexericaEngine?.profiles[0]?.instanceId, id)
  state.offer = { ...offer, baseUrl: 'https://other.invalid' }
  await host.refresh()
  assert.notEqual(host.status().mexericaEngine?.profiles[0]?.instanceId, id)
  assert.equal(host.open('transport', id), null)
  state.current = false
  assert.deepEqual(host.status(), {})
  host.close()
  await host.refresh()
  assert.deepEqual(host.status(), {})
})

test('refresh withdraws an instance whose origin was removed', async (t) => {
  const { start, root } = installed(t)
  const host = start()

  await host.refresh()
  const id = host.status().mexericaEngine?.profiles[0]?.instanceId

  assert.ok(id)
  const profiles = path.join(root, 'engine-profiles')
  const scope = readdirSync(profiles).find((s) => readdirSync(path.join(profiles, s)).includes(id))

  assert.ok(scope)
  unlinkSync(path.join(profiles, scope, id, 'origin.json'))
  await host.refresh()
  assert.deepEqual(host.status(), {})
  assert.equal(host.open('transport', id), null)
})

test('an in-flight authorization renewal is rechecked once and a refusal stops the turn', async (t) => {
  const { identity } = setup(t)
  let token = randomUUID()
  const stop = new AbortController()
  const access = {
    instanceId: 'engine-test',
    token: () => token,
    team: 'team',
    chat: 'bot',
    cancel: () => stop.abort(),
  }
  const turn = {
    conversation: 'a',
    text: () => {},
    prompt: 'hi',
    access,
    signal: stop.signal,
    revision: offer.revision,
  }
  let count = 0
  const secret = randomUUID()
  const lease = vpsLease(identity, access.instanceId, offer, async (auth) => {
    assert.equal(auth?.token, token)
    if (++count === 1) token = randomUUID()
    if (count > 2) throw new Error('Revoked')

    return { ...offer, key: secret }
  })

  assert.equal(await lease(vault).key(), null)
  assert.equal(count, 0)
  const connection = lease(vault, turn)

  assert.ok((await connection.key()) === secret)
  assert.equal(count, 2)
  assert.equal(await connection.key(), null)
  assert.ok(stop.signal.aborted)
})

test('a revoked turn cannot resume previous history', { timeout: 15000 }, async (t) => {
  const { start, state } = installed(t)
  const host = start()

  await host.refresh()
  const id = host.status().mexericaEngine?.profiles[0]?.instanceId

  assert.ok(id)
  const client = await connect(host, id)
  const meta = metadata({ NUPHOS_TOKEN: randomUUID() })
  const { sessionId } = await client.get('session/new', { _meta: meta })

  assert.ok(typeof sessionId === 'string')
  await client.get('session/prompt', message(sessionId, 'first', meta))
  state.available = false
  const keepAlive = setTimeout(() => host.close(), 12000)

  t.after(() => clearTimeout(keepAlive))
  const busy = () =>
    agentsInTurn({
      status: () => ({ agents: {}, ...host.status() }),
      connectRuntime: (purpose, provider, instanceId) => {
        assert.equal(provider, 'mexerica-engine')

        return host.open(purpose, instanceId)
      },
    })
  const waiting = client.get('session/prompt', message(sessionId, 'stall', meta))

  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.equal(await busy(), true)
  assert.deepEqual(await waiting, { stopReason: 'cancelled' })
  assert.equal(await busy(), false)
  state.available = true
  const replacement = await connect(host, id)

  assert.deepEqual(await replacement.get('session/resume', { sessionId, _meta: meta }), {
    _meta: { 'dev.openab/sessionAlive': false },
  })
})

test('a leased provider key is never stored in the Engine profile', async (t) => {
  const { identity, root, file } = setup(t)
  const providerKey = randomUUID()
  const read: import('./vps-vault.ts').ReadVault = async (access) =>
    access?.issue ? { ...offer, key: providerKey } : offer
  const engine = vpsEngine({ file, root, identity, current: () => true, notify: () => {}, read })

  t.after(() => engine.close())
  await engine.refresh()
  const instanceId = engine.status().mexericaEngine?.profiles[0]?.instanceId

  assert.ok(instanceId)
  const stop = new AbortController()
  const access = {
    instanceId,
    team: 'team',
    chat: 'chat',
    token: () => 'turn',
    cancel: () => stop.abort(),
  }
  const turn = {
    conversation: 'chat',
    prompt: 'test',
    text: () => {},
    access,
    revision: offer.revision,
    signal: stop.signal,
  }

  try {
    const credential = await vpsLease(identity, instanceId, offer, read)(vault, turn).key()

    assert.ok(credential === providerKey)
    for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue
      const body = readFileSync(path.join(entry.parentPath, entry.name))

      assert.equal(body.includes(providerKey), false)
    }
    assert.equal(JSON.stringify(engine.status()).includes(providerKey), false)
  } finally {
    stop.abort()
  }
})

test('probes never take credentials and a request requires the same revision', () => {
  assert.throws(() => checkedOffer({ ...offer, key: randomUUID() }))
  assert.throws(() => checkedOffer({ ...offer, baseUrl: 'http://example.invalid' }))
  assert.throws(() =>
    checkedOffer(offer, {
      issue: true,
      token: randomUUID(),
      team: 'team',
      chat: 'bot',
      instanceId: 'engine-test',
      revision: offer.revision,
    }),
  )
  assert.throws(() =>
    checkedOffer(offer, {
      issue: false,
      token: randomUUID(),
      team: 'team',
      chat: 'bot',
      instanceId: 'engine-test',
      revision: 'b'.repeat(64),
    }),
  )
})
