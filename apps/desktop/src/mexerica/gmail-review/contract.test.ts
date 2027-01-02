// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import {
  checkedDecision,
  decisionFor,
  parseDecisionOutcome,
  parseReviewList,
  parseReviewState,
  reviewRefusal,
  reviewUnsupported,
} from './contract.ts'

// The same file the backend's route test checks its answer against.
const fixture = JSON.parse(
  readFileSync(join(import.meta.dirname, 'contract.fixture.json'), 'utf8'),
) as { list: { pending: Record<string, unknown>[]; receipts: Record<string, unknown>[] } }
const pending = fixture.list.pending[0]
const sentinel = (body: object) => new Error(`__ATLAS_API_ERROR__${JSON.stringify(body)}`)

test('reads the list the server sends, field for field', () => {
  const list = parseReviewList(fixture.list)

  assert.ok(list)
  assert.equal(list.pending.length, 1)
  assert.deepEqual(list.pending[0], pending)
  assert.deepEqual(list.receipts[0], fixture.list.receipts[0])
})

test('a list in another shape reads as a server without the review', () => {
  const broken = [
    { ...fixture.list, version: 3 },
    { ...fixture.list, enabled: 'yes' },
    { ...fixture.list, pending: [{ ...pending, kind: 'gmail.send.v2' }] },
    { ...fixture.list, pending: [{ ...pending, approvalId: '../other' }] },
    { ...fixture.list, pending: [{ ...pending, revision: 'has spaces' }] },
    { ...fixture.list, pending: [{ ...pending, expiresAt: 'soon' }] },
    { ...fixture.list, pending: [{ ...pending, body: 5 }] },
    { ...fixture.list, pending: [{ ...pending, status: 'sent' }] },
    { ...fixture.list, receipts: [{ ...fixture.list.receipts[0], status: 'gone' }] },
    { ...fixture.list, nextCursor: 3 },
    [],
    null,
  ]

  for (const value of broken) assert.equal(parseReviewList(value), null)
})

test('a pending review keeps only the known fields', () => {
  const state = parseReviewState({ ...pending, extra: '<script>' })

  assert.deepEqual(state, pending)
  assert.deepEqual(parseReviewState(fixture.list.receipts[0]), fixture.list.receipts[0])

  const stamp = '---\nTriggered automatically via Mexerica bot "bot:s1" (trigger)'
  const stamped = parseReviewState({ ...pending, provenanceStamp: stamp })

  assert.deepEqual(stamped, { ...pending, provenanceStamp: stamp })
  assert.equal(parseReviewState({ ...pending, provenanceStamp: 123 }), null)

  // Version 2 review lists (carrying provenanceStamp) parse cleanly on updated Desktop; v3 is rejected.
  const v2 = parseReviewList({
    ...fixture.list,
    version: 2,
    pending: [{ ...pending, provenanceStamp: stamp }],
  })

  assert.equal(v2?.version, 2)
  assert.equal(v2?.pending[0]?.provenanceStamp, stamp)
  assert.equal(parseReviewList({ ...fixture.list, version: 3 }), null)
})

test('a decision is rebuilt with exactly its own keys', () => {
  const revision = String(pending.revision)

  assert.deepEqual(decisionFor({ revision }, 'allow'), { revision, decision: 'allow' })
  assert.deepEqual(decisionFor({ revision }, { subject: 'A', body: 'B' }), {
    revision,
    decision: 'edit_allow',
    edit: { subject: 'A', body: 'B' },
  })
  assert.deepEqual(checkedDecision({ revision, decision: 'reject' }), {
    revision,
    decision: 'reject',
  })
  for (const value of [
    { revision, decision: 'allow', to: 'x@y.test' },
    { revision, decision: 'edit_allow', edit: { subject: 'A', body: 'B', to: 'x@y.test' } },
    { revision, decision: 'edit_allow', edit: { subject: 'A' } },
    { revision, decision: 'edit_allow' },
    { revision: 'bad revision', decision: 'allow' },
    { decision: 'allow' },
    { revision, decision: 'always' },
  ]) {
    assert.equal(checkedDecision(value), null)
  }
})

test('only the three final answers of a decision are read', () => {
  const approvalId = String(pending.approvalId)

  assert.deepEqual(parseDecisionOutcome({ approvalId, status: 'sent' }), {
    approvalId,
    status: 'sent',
  })
  assert.equal(parseDecisionOutcome({ approvalId, status: 'executing' }), null)
  assert.equal(parseDecisionOutcome({ approvalId: 'x/y', status: 'sent' }), null)
})

test('a refusal keeps its code and field, never its text', () => {
  const refusal = reviewRefusal(
    sentinel({
      message: 'any text',
      code: 'invalid_field',
      details: { field: 'subject', problem: 'too_long', echo: 'secret' },
    }),
  )

  assert.deepEqual(refusal, { code: 'invalid_field', field: 'subject', problem: 'too_long' })
  assert.deepEqual(reviewRefusal(new TypeError('fetch failed')), { code: 'network' })
  assert.deepEqual(
    reviewRefusal(sentinel({ message: 'x', code: 'already_decided', details: { status: 'sent' } })),
    { code: 'already_decided' },
  )
})

test('a server without the review is told apart from a missing chat', () => {
  assert.equal(reviewUnsupported(sentinel({ message: 'x', code: 'route_not_found' })), true)
  assert.equal(
    reviewUnsupported(
      sentinel({
        message: 'Route GET /agent/conversations/a/gmail-reviews not found',
        code: 'not_found',
      }),
    ),
    true,
  )
  assert.equal(
    reviewUnsupported(sentinel({ message: 'Conversation not found', code: 'not_found' })),
    false,
  )
})

test('only known evidence reaches the review, never the decision', () => {
  const recipientSource = { message: true, outside: 'file' }
  const state = parseReviewState({
    ...pending,
    recipientSource: { ...recipientSource, text: 'hidden' },
  })

  assert.deepEqual(state, { ...pending, recipientSource })
  assert.deepEqual(
    parseReviewState({ ...pending, recipientSource: { message: true, outside: 'made up' } }),
    { ...pending, recipientSource: { message: false } },
  )
  assert.equal(
    checkedDecision({ revision: pending.revision, decision: 'allow', recipientSource }),
    null,
  )
})
