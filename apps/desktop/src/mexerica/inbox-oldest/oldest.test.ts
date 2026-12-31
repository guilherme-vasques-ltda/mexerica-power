// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { TOOL_APPROVAL } from '../../views/inbox/inboxItems.ts'

import { oldestLabel, oldestQuestion, stillListed } from './oldest.ts'

import type { InboxQuestion } from '../../views/inbox/inboxItems.ts'

const NOW = Date.parse('2026-12-31T18:00:00Z')

const row = (
  id: string,
  askedAt: string,
  extra: { category?: string; snoozedUntil?: string; expiresAt?: string; status?: 'open' } = {},
): InboxQuestion =>
  ({
    conversation: { sessionId: id[0] ?? 'a', title: 'Loja' },
    request: {
      id,
      category: extra.category ?? 'preference',
      question: id,
      askedAt,
      status: extra.status ?? 'open',
      ...(extra.snoozedUntil ? { snoozedUntil: extra.snoozedUntil } : {}),
      ...(extra.expiresAt ? { expiresAt: extra.expiresAt } : {}),
    },
  }) as InboxQuestion

test('the oldest eligible question wins, and a tie goes to the smaller id', () => {
  const ten = row('a-10', '2026-12-31T10:00:00Z')
  const fourteen = row('a-14', '2026-12-31T14:00:00Z')
  const noon = row('b-12', '2026-12-31T12:00:00Z')

  assert.equal(oldestQuestion([fourteen, ten, noon], NOW)?.request.id, 'a-10')
  assert.equal(
    oldestQuestion([row('m', '2026-12-31T10:00:00Z'), row('a', '2026-12-31T10:00:00Z')], NOW)
      ?.request.id,
    'a',
  )
})

test('tool approvals and authorization categories are not questions', () => {
  const question = row('q', '2026-12-31T12:00:00Z')
  const older = [
    row('tool', '2026-12-31T08:00:00Z', { category: TOOL_APPROVAL }),
    row('ok', '2026-12-31T09:00:00Z', { category: 'approval' }),
    row('desk', '2026-12-31T09:30:00Z', { category: 'computer' }),
  ]

  assert.equal(oldestQuestion([...older, question], NOW)?.request.id, 'q')
  assert.equal(oldestQuestion(older, NOW), undefined)
})

test('a risk tradeoff and a secret request stay questions; an unknown category does too', () => {
  const risk = row('risk', '2026-12-31T11:00:00Z', { category: 'risk_tradeoff' })
  const secret = row('key', '2026-12-31T10:00:00Z', { category: 'credential' })

  assert.equal(oldestQuestion([risk, secret], NOW)?.request.id, 'key')
  assert.equal(
    oldestQuestion([row('old', '2026-12-31T09:00:00Z', { category: 'later' })], NOW)?.request.id,
    'old',
  )
})

test('snoozed and expired rows follow the listing rules, and a bad time never wins', () => {
  const live = row('live', '2026-12-31T15:00:00Z')
  const rows = [
    row('asleep', '2026-12-31T08:00:00Z', { snoozedUntil: '2026-12-31T20:00:00Z' }),
    row('gone', '2026-12-31T07:00:00Z', { expiresAt: '2026-12-31T12:00:00Z' }),
    row('bad', 'not-a-time'),
    live,
  ]

  assert.equal(oldestQuestion(rows, NOW)?.request.id, 'live')
  assert.equal(oldestQuestion([row('bad', 'not-a-time')], NOW), undefined)
  assert.equal(
    oldestQuestion(
      [row('back', '2026-12-31T08:00:00Z', { snoozedUntil: '2026-12-31T12:00:00Z' }), live],
      NOW,
    )?.request.id,
    'back',
  )
})

test('a question that left the list is not opened as another', () => {
  const ten = row('a-10', '2026-12-31T10:00:00Z')
  const noon = row('b-12', '2026-12-31T12:00:00Z')

  assert.equal(stillListed([ten, noon], 'a-10', NOW), 'a-10')
  assert.equal(stillListed([noon], 'a-10', NOW), undefined)
})

test('the label names the oldest, and only the loaded ones when the listing stopped early', () => {
  const at = '2026-12-29T18:00:00Z'

  assert.match(oldestLabel(at, NOW, 'en', false), /^Oldest · /)
  assert.match(oldestLabel(at, NOW, 'en', true), /^Oldest of the loaded ones · /)
  assert.notEqual(oldestLabel(at, NOW, 'en', false), oldestLabel(at, NOW + 86_400_000, 'en', false))
})
