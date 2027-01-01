import assert from 'node:assert/strict'
import { test } from 'node:test'

import { readCapabilities } from '../../../shared/mexerica/bot-bridge-capabilities.ts'

import { ago, bridgeState, connectorUrl, nextBotName, withDelivery } from './connectionState.ts'
import { deliveryText, grokHint } from './deliveryText.ts'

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

const requestId = '44444444-4444-4444-8444-444444444444'
const withRequest = (delivery: Record<string, unknown>, extra: Partial<BridgeLink> = {}) =>
  link({
    seenAt: '2026-12-19T11:58:00Z',
    bell: {
      configured: true,
      on: true,
      host: 'grok.com',
      notifiedAt: '2026-12-19T11:59:00Z',
      state: 'rung',
    },
    conversations: [
      {
        channel,
        kind: 'direct',
        waiting: true,
        delivery: { requestId, ...delivery } as { requestId: string },
      },
    ],
    ...extra,
  })
const shown = (value: BridgeLink, offer: 1 | undefined) =>
  bridgeState(withDelivery([value], offer)[0], channel, now)

test('a server without delivery keeps the older words, whatever the reply carries', () => {
  const answered = withRequest({ answeredAt: '2026-12-19T11:59:30Z' })
  const older = readCapabilities({ providers: ['grok'], schedule: true })

  assert.equal(older.delivery, undefined)
  assert.equal(withDelivery([answered], older.delivery)[0].conversations[0].delivery, undefined)
  assert.deepEqual(shown(answered, older.delivery), { kind: 'rung', at: '2026-12-19T11:59:00Z' })
  assert.deepEqual(shown(answered, readCapabilities({ delivery: 2 }).delivery), {
    kind: 'rung',
    at: '2026-12-19T11:59:00Z',
  })
  assert.deepEqual(bridgeState(link({ seenAt: '2026-12-19T11:58:00Z' }, true), channel, now), {
    kind: 'waiting',
  })
})

test('with delivery, the furthest step a date proves is shown', () => {
  const notice = '2026-12-19T11:58:30Z'
  const fetched = '2026-12-19T11:59:00Z'
  const answered = '2026-12-19T11:59:30Z'

  assert.deepEqual(shown(withRequest({ noticeAcceptedAt: notice }), 1), {
    kind: 'noticed',
    at: notice,
  })
  assert.deepEqual(shown(withRequest({ noticeAcceptedAt: notice, fetchedAt: fetched }), 1), {
    kind: 'fetched',
    at: fetched,
  })
  assert.deepEqual(
    shown(withRequest({ noticeAcceptedAt: notice, fetchedAt: fetched, answeredAt: answered }), 1),
    { kind: 'answered', at: answered },
  )
  assert.deepEqual(shown(withRequest({ fetchedAt: fetched }), 1), { kind: 'fetched', at: fetched })
})

test('with no date, nothing moves past sent: not the bell, the last visit nor waiting', () => {
  assert.deepEqual(shown(withRequest({}), 1), { kind: 'waiting' })
  const idle = withRequest({}, {})

  idle.conversations[0].waiting = false
  assert.deepEqual(shown(idle, 1), { kind: 'waiting' })
  assert.deepEqual(shown(withRequest({ fetchedAt: 'yesterday', answeredAt: 7 }), 1), {
    kind: 'waiting',
  })
  const missed = withRequest({ noticeAcceptedAt: '2026-12-19T11:58:30Z' })

  missed.bell = { ...missed.bell!, state: 'missed' } as BridgeLink['bell']
  assert.deepEqual(shown(missed, 1), { kind: 'missed' })
})

test('delivery is shown for bridge providers, never on a paused conversation or API agent', () => {
  const answeredAt = '2026-12-19T11:59:30Z'

  for (const providerId of ['grok', 'muse', 'dots'] as const)
    assert.deepEqual(shown(withRequest({ answeredAt }, { providerId }), 1), {
      kind: 'answered',
      at: answeredAt,
    })
  for (const providerId of ['capy', 'devin'] as const)
    assert.equal(
      withDelivery([withRequest({ answeredAt }, { providerId })], 1)[0].conversations[0].delivery,
      undefined,
    )

  const paused = withRequest({ answeredAt })

  paused.conversations[0].paused = true
  assert.deepEqual(shown(paused, 1), { kind: 'paused' })
  assert.equal(
    withDelivery([withRequest({ answeredAt })], 1)[0].conversations[0].delivery?.requestId,
    requestId,
  )
})

test('Dots keeps the visit and waiting states from servers without Dots receipts', () => {
  const seenAt = '2026-12-19T11:58:00Z'
  const dots = { providerId: 'dots' as const, seenAt, bell: undefined }

  assert.deepEqual(shown(link(dots), 1), { kind: 'seen', at: seenAt })
  assert.deepEqual(shown(link(dots, true), 1), { kind: 'waiting' })
  assert.deepEqual(shown(withRequest({ fetchedAt: seenAt }, dots), undefined), { kind: 'waiting' })
  assert.deepEqual(shown(withRequest({ fetchedAt: seenAt }, dots), 1), {
    kind: 'fetched',
    at: seenAt,
  })
})

test('the words never claim a visit, a reading or a reply that no date proves', () => {
  const at = '2026-12-19T11:58:00Z'

  assert.equal(
    deliveryText({ kind: 'noticed', at }, now, 'Grok'),
    'Notice accepted 2 min. ago — Grok has not fetched your message yet',
  )
  assert.equal(
    deliveryText({ kind: 'fetched', at }, now, 'Muse'),
    'Muse fetched your message 2 min. ago',
  )
  assert.equal(
    deliveryText({ kind: 'answered', at }, now, 'Grok'),
    'Reply from Grok saved 2 min. ago',
  )
})

test('the hint under the composer claims no notice or reply that nothing confirms', () => {
  const routine = {
    configured: true as const,
    on: true,
    host: 'grok.com',
    notifiedAt: '2026-12-19T11:59:00Z',
    state: 'rung' as const,
  }
  const neutral = 'Messages are available for Grok to fetch for up to 30 minutes.'
  const configured = link({ seenAt: '2026-12-19T11:58:00Z', bell: routine }, true)

  assert.equal(grokHint(configured, bridgeState(configured, channel, now)), neutral)
  assert.equal(grokHint(configured, { kind: 'waiting' }), neutral)
  assert.equal(grokHint(configured, { kind: 'noticed', at: routine.notifiedAt }), neutral)
  assert.doesNotMatch(grokHint(configured), /notified|answers here/u)
  assert.equal(
    grokHint(configured, { kind: 'missed' }),
    'Grok did not answer the notice. Ask there: “check my messages on Mexerica”.',
  )
  for (const bell of [undefined, { configured: false as const }, { ...routine, on: false }])
    assert.equal(
      grokHint({ bell }),
      'Grok reads it when you ask there: tell Grok “check my messages on Mexerica”',
    )
})

test('a successful check-in is scoped to the conversation and is separate from delivery', () => {
  const seenAt = '2026-12-19T11:58:00Z'
  const at = '2026-12-19T11:57:00Z'
  const bot = link({ seenAt }, true)
  const own = { ...bot.conversations[0]!, lastCheckInAt: null }

  assert.deepEqual(bridgeState({ ...bot, conversations: [own] }, channel, now), {
    kind: 'checked-in',
    at: null,
  })
  assert.deepEqual(
    bridgeState({ ...bot, conversations: [{ ...own, lastCheckInAt: at }] }, channel, now),
    { kind: 'checked-in', at },
  )
})

test('Grok still shows a missed notice for waiting requests when check-ins are supported', () => {
  const bell = { configured: true, on: true, host: 'grok.com', state: 'missed' } as const

  for (const at of [null, '2026-12-19T11:57:00Z']) {
    const waiting = { channel, kind: 'direct' as const, lastCheckInAt: at, waiting: true }
    const bot = link({ bell, conversations: [waiting] })

    assert.deepEqual(bridgeState(bot, channel, now), { kind: 'missed' })
    assert.deepEqual(
      bridgeState(link({ bell, conversations: [{ ...waiting, waiting: false }] }), channel, now),
      { kind: 'checked-in', at },
    )
  }
})

test('a rejected test on its own does not report a missed message', () => {
  const at = '2026-12-19T11:57:00Z'
  const bell = {
    configured: true,
    on: true,
    host: 'grok.com',
    state: 'idle',
    failed: 'rejected',
    test: { status: 'rejected', scheduledAt: at, completedAt: at },
  } as const
  const conversations = [{ channel, kind: 'direct' as const, lastCheckInAt: at, waiting: true }]

  assert.deepEqual(
    bridgeState(link({ bell: { ...bell, testOnlyFailure: true }, conversations }), channel, now),
    { kind: 'checked-in', at },
  )
  assert.deepEqual(bridgeState(link({ bell, conversations }), channel, now), { kind: 'missed' })
})
