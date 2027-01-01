// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { TOOL_APPROVAL } from '../../views/inbox/inboxItems.ts'

import { oldestLabel, oldestQuestion } from './oldest.ts'

import type { InboxQuestion } from '../../views/inbox/inboxItems.ts'

const NOW = Date.parse('2026-12-31T18:00:00Z')

const row = (id: string, askedAt: string, category = 'preference'): InboxQuestion =>
  ({
    conversation: { sessionId: id[0] ?? 'a', title: 'Loja' },
    request: { id, category, question: id, askedAt, status: 'open' },
  }) as InboxQuestion

test('the oldest eligible question wins, and a tie goes to the smaller id', () => {
  const ten = row('a-10', '2026-12-31T10:00:00Z')
  const fourteen = row('a-14', '2026-12-31T14:00:00Z')
  const noon = row('b-12', '2026-12-31T12:00:00Z')

  assert.equal(oldestQuestion([fourteen, ten, noon])?.request.id, 'a-10')
  assert.equal(
    oldestQuestion([row('m', '2026-12-31T10:00:00Z'), row('a', '2026-12-31T10:00:00Z')])?.request
      .id,
    'a',
  )
})

test('tool approvals and authorization categories are not questions', () => {
  const question = row('q', '2026-12-31T12:00:00Z')
  const older = [
    row('tool', '2026-12-31T08:00:00Z', TOOL_APPROVAL),
    row('ok', '2026-12-31T09:00:00Z', 'approval'),
    row('desk', '2026-12-31T09:30:00Z', 'computer'),
  ]

  assert.equal(oldestQuestion([...older, question])?.request.id, 'q')
  assert.equal(oldestQuestion(older), undefined)
})

test('a risk tradeoff and a secret request stay questions; an unknown category does too', () => {
  const risk = row('risk', '2026-12-31T11:00:00Z', 'risk_tradeoff')
  const secret = row('key', '2026-12-31T10:00:00Z', 'credential')

  assert.equal(oldestQuestion([risk, secret])?.request.id, 'key')
  assert.equal(oldestQuestion([row('old', '2026-12-31T09:00:00Z', 'later')])?.request.id, 'old')
})

test('a time that does not parse never wins', () => {
  const live = row('live', '2026-12-31T15:00:00Z')

  assert.equal(oldestQuestion([row('bad', 'not-a-time'), live])?.request.id, 'live')
  assert.equal(oldestQuestion([row('bad', 'not-a-time')]), undefined)
})

test('the label names the oldest, and only the loaded ones when the listing stopped early', () => {
  const at = '2026-12-29T18:00:00Z'

  assert.match(oldestLabel(at, NOW, 'en', false), /^Oldest · /)
  assert.match(oldestLabel(at, NOW, 'en', true), /^Oldest of the loaded ones · /)
  assert.notEqual(oldestLabel(at, NOW, 'en', false), oldestLabel(at, NOW + 86_400_000, 'en', false))
})
