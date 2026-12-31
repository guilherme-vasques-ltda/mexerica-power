import assert from 'node:assert/strict'
import { test } from 'node:test'

import { receiptText } from './receiptState.ts'

import type { BridgeReceipt } from '../../../shared/mexerica/bot-bridge-receipts'

test('a reserved request is only reported as fetched with a valid pickup date', () => {
  const claimed: BridgeReceipt = {
    state: 'claimed',
    requestId: '11111111-1111-4111-8111-111111111111',
    linkId: '22222222-2222-4222-8222-222222222222',
    expiresAt: '2026-12-20T12:30:00Z',
  }
  const now = Date.parse('2026-12-20T12:00:00Z')
  const fetchedAt = '2026-12-20T11:58:00Z'

  assert.equal(receiptText(claimed, 'Muse', now), 'Pickup not confirmed')
  assert.equal(
    receiptText({ ...claimed, fetchedAt: 'invalid' }, undefined, now),
    'Pickup not confirmed',
  )
  assert.equal(
    receiptText({ ...claimed, fetchedAt }, 'Muse', now),
    'Muse fetched your message 2 min. ago',
  )
  assert.equal(receiptText({ ...claimed, fetchedAt }, undefined, now), 'Message fetched')
})
