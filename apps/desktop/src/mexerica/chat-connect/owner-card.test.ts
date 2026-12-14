import assert from 'node:assert/strict'
import { test } from 'node:test'

import { ownerCard, ownerLoginEnabled } from './owner-card.ts'

import type { OwnerChannel, Origin } from './owner-card.ts'

const origin: Origin = {
  userId: 'owner',
  teamId: 'team',
  botId: 'bot',
  sessionId: 'bot',
  requestId: 'card',
  deviceId: 'device',
}
const issuer = 'https://example.com'
const resource = `${issuer}/mcp`
const existing = { id: 'existing', name: 'example', url: resource, updatedAt: 'one', headers: [] }

function fixture(overrides: Partial<OwnerChannel> = {}) {
  const events: string[] = []
  const channel: OwnerChannel = {
    current: async () => true,
    discover: async () => ({ resource, issuer, scopes: ['catalog:read', 'blog:publish'] }),
    list: async () => [existing],
    register: async () => {
      events.push('register')

      return existing
    },
    authorize: async () => {
      events.push('authorize')

      return { id: 'grant', scopes: ['catalog:read'], fingerprint: 'a'.repeat(64) }
    },
    verify: async () => {
      events.push('verify')

      return 'available'
    },
    commit: async () => {
      events.push('commit')

      return true
    },
    discard: async () => {
      events.push('discard')
    },
    ...overrides,
  }

  return { events, card: ownerCard(origin, channel) }
}

test('off by default, discovery reuses the exact registered resource and only offers read access', async () => {
  assert.equal(ownerLoginEnabled, false)
  const { card, events } = fixture()
  const preview = await card.prepare(`${issuer}/management`)

  assert.deepEqual(preview, {
    resource,
    issuer,
    name: 'example',
    scopes: ['catalog:read'],
    existing: true,
  })
  assert.deepEqual(events, [])
  const results = await Promise.all([card.confirm(), card.confirm()])

  assert.deepEqual(
    results.sort((a, b) => a.localeCompare(b)),
    ['applied', 'closed'],
  )
  assert.deepEqual(events, ['authorize', 'verify', 'commit'])
})

test('no selection or wake after denial, stale identity, broad access or external login failure', async () => {
  for (const status of ['authorization_required', 'denied', 'unavailable'] as const) {
    const { card, events } = fixture({ verify: async () => status })

    await card.prepare(issuer)
    assert.equal(await card.confirm(), status)
    assert.deepEqual(events, ['authorize', 'discard'])
  }
  const wide = fixture({
    authorize: async () => ({
      id: 'grant',
      scopes: ['catalog:read', 'blog:publish'],
      fingerprint: 'a'.repeat(64),
    }),
  })

  await wide.card.prepare(issuer)
  assert.equal(await wide.card.confirm(), 'denied')
  assert.deepEqual(wide.events, ['discard'])
  const blocked = fixture({ current: async () => false })

  await assert.rejects(blocked.card.prepare(issuer))
  assert.deepEqual(blocked.events, [])
})

test('no guessing another origin, ambiguous registrations or stale consent', async () => {
  for (const overrides of [
    { list: async () => [existing, existing] },
    {
      discover: async () => ({
        issuer,
        resource: 'https://other.example.com/mcp',
        scopes: ['read'],
      }),
    },
    { discover: async () => ({ issuer, resource, scopes: ['all'] }) },
    { list: async () => [{ ...existing, headers: ['Authorization'] }] },
  ]) {
    const f = fixture(overrides)

    await assert.rejects(f.card.prepare(issuer))
    assert.deepEqual(f.events, [])
  }
  const f = fixture()

  await f.card.prepare(issuer)
  f.card.cancel()
  assert.equal(await f.card.confirm(), 'closed')
  assert.deepEqual(f.events, [])
})

test('only the confirmation creates a registration with an ASCII identifier; no duplicate on race', async () => {
  let servers: (typeof existing)[] = []
  const f = fixture({ list: async () => servers })
  const preview = await f.card.prepare(issuer)

  assert.match(preview.name, /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u)
  assert.deepEqual(f.events, [])
  servers = [existing]
  assert.equal(await f.card.confirm(), 'closed')
  assert.deepEqual(f.events, [])
})
