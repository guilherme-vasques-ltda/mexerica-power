import assert from 'node:assert/strict'
import { test } from 'node:test'

import { ago, bridgeState, connectorUrl, nextBotName } from './connectionState.ts'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge.ts'

const channel = '33333333-3333-4333-8333-333333333333'
const now = Date.parse('2026-12-19T12:00:00Z')
const link = (extra: Partial<BridgeLink> = {}, waiting?: boolean): BridgeLink => ({
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Grok',
  account: 'Grok',
  provider: 'Grok Bot',
  activation: 'manual',
  expiresAt: '2026-12-20T10:00:00Z',
  conversations: [{ channel, kind: 'direct', ...(waiting === undefined ? {} : { waiting }) }],
  ...extra,
})

test('state says in plain words where the connection stands', () => {
  assert.deepEqual(bridgeState(link({ seenAt: null }), channel, now), { kind: 'setup' })
  assert.deepEqual(bridgeState(link({ seenAt: '2026-12-19T11:58:00Z' }, true), channel, now), {
    kind: 'waiting',
  })
  assert.deepEqual(bridgeState(link({ seenAt: '2026-12-19T11:58:00Z' }, false), channel, now), {
    kind: 'seen',
    at: '2026-12-19T11:58:00Z',
  })
  assert.deepEqual(
    bridgeState(link({ seenAt: null, expiresAt: '2026-12-19T11:00:00Z' }), channel, now),
    { kind: 'expired' },
  )
  const paused = link({ seenAt: null, conversations: [{ channel, kind: 'direct', paused: true }] })

  assert.deepEqual(bridgeState(paused, channel, now), { kind: 'paused' })
})

test('an older server that says nothing about Grok visits is not shown as unconnected', () => {
  assert.deepEqual(bridgeState(link({ expiresAt: undefined }), channel, now), { kind: 'unknown' })
})

test('one plain name per connection', () => {
  assert.equal(nextBotName([]), 'Grok')
  assert.equal(nextBotName(['grok', 'Grok 2']), 'Grok 3')
  assert.equal(nextBotName(['Sabiá']), 'Grok')
})

test('connector address and relative time', () => {
  assert.equal(
    connectorUrl('https://api.example.invalid/'),
    'https://api.example.invalid/mexerica-bot-bridge/mcp',
  )
  assert.equal(ago('2026-12-19T11:58:00Z', now, 'en'), '2 min. ago')
  assert.equal(ago('2026-12-19T11:59:40Z', now, 'en'), 'this minute')
})

test('with the routine, the state says when Grok was notified and when it did not come', () => {
  const seenAt = '2026-12-19T11:50:00Z'
  const bell = {
    configured: true as const,
    on: true,
    host: 'grok.com',
    notifiedAt: '2026-12-19T11:59:00Z',
  }

  assert.deepEqual(
    bridgeState(link({ seenAt, bell: { ...bell, state: 'rung' } }, true), channel, now),
    {
      kind: 'rung',
      at: bell.notifiedAt,
    },
  )
  assert.deepEqual(
    bridgeState(link({ seenAt, bell: { ...bell, state: 'missed' } }, true), channel, now),
    { kind: 'missed' },
  )
  // Nothing waits: the last contact counts, whatever the routine said before.
  assert.deepEqual(
    bridgeState(link({ seenAt, bell: { ...bell, state: 'missed' } }, false), channel, now),
    { kind: 'seen', at: seenAt },
  )
  assert.deepEqual(bridgeState(link({ seenAt, bell: { configured: false } }, true), channel, now), {
    kind: 'waiting',
  })
  assert.deepEqual(
    bridgeState(
      link({ seenAt, bell: { ...bell, state: 'rung', failed: 'rejected' } }, true),
      channel,
      now,
    ),
    { kind: 'missed' },
  )
})
