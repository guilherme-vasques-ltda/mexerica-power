// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isExpected, roundTripSteps } from './roundTrip.ts'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'
import type { BridgeReceipt } from '../../../shared/mexerica/bot-bridge-receipts'

const channel = '22222222-2222-4222-8222-222222222222'
const at = (minute: number) => `2026-12-20T11:${String(minute).padStart(2, '0')}:00.000Z`
const link = (lastCheckInAt: string | null, bellOn?: boolean): BridgeLink => ({
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Grok',
  account: 'Fictícia',
  provider: 'Grok Bot',
  activation: 'manual',
  ...(bellOn !== undefined && {
    bell: { configured: true, on: bellOn, host: 'grok.com', state: 'idle' },
  }),
  conversations: [{ channel, kind: 'direct', lastCheckInAt }],
})
const receipt = (fields: Partial<BridgeReceipt> = {}): BridgeReceipt => ({
  requestId: '33333333-3333-4333-8333-333333333333',
  linkId: '11111111-1111-4111-8111-111111111111',
  state: 'pending',
  createdAt: at(10),
  expiresAt: at(40),
  ...fields,
})
const proven = (...args: Parameters<typeof roundTripSteps>) =>
  roundTripSteps(...args).flatMap((step) => (step.at ? [step.kind] : []))

test('an accepted notice is not a visit, a pickup or a reply', () => {
  assert.deepEqual(proven(link(at(5), true), channel, receipt({ noticeAcceptedAt: at(11) })), [
    'notice',
  ])
})

test('a visit counts only after the question, and it is not a pickup', () => {
  assert.deepEqual(proven(link(at(9)), channel, receipt()), [])
  assert.deepEqual(proven(link(at(12)), channel, receipt()), ['visit'])
  assert.deepEqual(proven(link(null), channel, receipt()), [])
})

test('a pickup proves the visit, and only the answered state proves the reply', () => {
  const fetched = receipt({ state: 'claimed', fetchedAt: at(12) })

  assert.deepEqual(proven(link(at(12)), channel, fetched), ['visit', 'pickup'])
  assert.deepEqual(proven(link(at(12)), channel, { ...fetched, state: 'expired' }), [
    'visit',
    'pickup',
  ])
  assert.deepEqual(
    proven(link(at(12)), channel, { ...fetched, state: 'answered', answeredAt: at(13) }),
    ['visit', 'pickup', 'reply'],
  )
})

test('the notice step exists only when a notice can go out or already did', () => {
  const kinds = (...args: Parameters<typeof roundTripSteps>) =>
    roundTripSteps(...args).map(({ kind }) => kind)

  assert.deepEqual(kinds(link(null), channel, undefined), ['visit', 'pickup', 'reply'])
  assert.deepEqual(kinds(link(null, false), channel, undefined), ['visit', 'pickup', 'reply'])
  assert.equal(kinds(link(null, true), channel, undefined)[0], 'notice')
  assert.equal(
    kinds(link(null, false), channel, receipt({ noticeAcceptedAt: at(11) }))[0],
    'notice',
  )
})

test('the expected answer is recognised with other case, marks or a short lead, never by part of it', () => {
  for (const reply of ['ORCHARD 41', '**Orchard 41.**', 'Sure: orchard 41'])
    assert.equal(isExpected(reply, 'ORCHARD 41'), true, reply)
  for (const reply of ['ORCHARD 4', 'ORCHARD 412', 'Hello', ''])
    assert.equal(isExpected(reply, 'ORCHARD 41'), false, reply)
  assert.equal(isExpected('「果樹園 41」', '果樹園 41'), true)
})
