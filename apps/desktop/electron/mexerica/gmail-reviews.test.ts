// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'

// MEP-805: the renderer reaches only these three routes, with checked ids and the exact JSON.
const calls: { method: string; route: string; body?: unknown; opts?: unknown }[] = []
let reply: unknown
let failure: Error | null = null

const apiError = (code: string, details?: unknown) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code, message: 'x', details })}`)

mock.module('../atlas/client.ts', {
  namedExports: {
    call: async (method: string, route: string, body?: unknown, opts?: unknown) => {
      calls.push({ method, route, body, opts })
      if (failure) throw failure

      return reply
    },
  },
})

const { decideGmailReview, listGmailReviews, readGmailReview } = await import('./gmail-reviews.ts')

const TEAM = 'a'.repeat(24)
const pending = {
  approvalId: 'review-1',
  kind: 'gmail.send.v1',
  revision: 'gmail.send.v1:abc',
  expiresAt: '2026-12-15T12:10:00.000Z',
  from: 'dona@exemplo.test',
  to: 'ana@exemplo.test',
  subject: 'Assunto',
  body: 'Corpo',
  status: 'pending',
}

beforeEach(() => {
  calls.length = 0
  reply = undefined
  failure = null
})

test('lists with the team scope, never retried past the account, and parses the reply', async () => {
  reply = { version: 1, enabled: true, pending: [pending], nextCursor: null, receipts: [] }
  const list = await listGmailReviews('chat:1', TEAM)

  assert.equal(list?.pending[0]?.subject, 'Assunto')
  assert.deepEqual(calls, [
    {
      method: 'GET',
      route: `/agent/conversations/chat%3A1/gmail-reviews?teamId=${TEAM}&provenanceFooter=1`,
      body: undefined,
      opts: { noRedirect: true },
    },
  ])
})

test('a server without the review reads as null; a reply in another shape too', async () => {
  failure = apiError('route_not_found')
  assert.equal(await listGmailReviews('c1', TEAM), null)
  failure = null
  reply = { version: 2, pending: [] }
  assert.equal(await listGmailReviews('c1', TEAM), null)
  reply = {
    version: 1,
    enabled: true,
    pending: [{ ...pending, to: 1 }],
    nextCursor: null,
    receipts: [],
  }
  assert.equal(await listGmailReviews('c1', TEAM), null)
})

test('decides with exactly the rebuilt decision, once, with no retry', async () => {
  reply = { approvalId: 'review-1', status: 'sent' }
  const outcome = await decideGmailReview('c1', TEAM, 'review-1', {
    revision: 'gmail.send.v1:abc',
    decision: 'edit_allow',
    edit: { subject: 'Novo', body: 'Texto' },
  })

  assert.deepEqual(outcome, { approvalId: 'review-1', status: 'sent' })
  assert.deepEqual(calls, [
    {
      method: 'POST',
      route: `/agent/conversations/c1/gmail-reviews/review-1/decision?teamId=${TEAM}&provenanceFooter=1`,
      body: {
        revision: 'gmail.send.v1:abc',
        decision: 'edit_allow',
        edit: { subject: 'Novo', body: 'Texto' },
      },
      opts: { retry: false, noRedirect: true, timeoutMs: 45_000 },
    },
  ])
})

test('refuses bad ids and any decision with more than its fields, before any call', async () => {
  const bad: [string, string, string, unknown][] = [
    ['c/1', TEAM, 'review-1', { revision: 'r', decision: 'allow' }],
    ['c1', 'not-a-team', 'review-1', { revision: 'r', decision: 'allow' }],
    ['c1', TEAM, '../x', { revision: 'r', decision: 'allow' }],
    ['c1', TEAM, 'review-1', { revision: 'r', decision: 'allow', to: 'x@y.test' }],
    ['c1', TEAM, 'review-1', { revision: 'r', decision: 'edit_allow', edit: { subject: 's' } }],
    [
      'c1',
      TEAM,
      'review-1',
      { revision: 'r', decision: 'edit_allow', edit: { subject: 's', body: 'b', cc: 'x' } },
    ],
    ['c1', TEAM, 'review-1', { revision: 'r', decision: 'approve' }],
    ['c1', TEAM, 'review-1', null],
  ]

  for (const args of bad) {
    await assert.rejects(decideGmailReview(...args))
  }
  await assert.rejects(readGmailReview('c1', TEAM, 'a b'))
  await assert.rejects(listGmailReviews('c1', 'x'))
  assert.equal(calls.length, 0)
})

test('an answer for another review is not taken as this one', async () => {
  reply = { approvalId: 'review-2', status: 'sent' }
  await assert.rejects(
    decideGmailReview('c1', TEAM, 'review-1', { revision: 'r', decision: 'allow' }),
  )
})

test('reads one review as pending or as a receipt with no text', async () => {
  reply = {
    approvalId: 'review-1',
    status: 'unknown',
    at: '2026-12-15T12:00:00.000Z',
    code: 'unknown',
  }
  assert.deepEqual(await readGmailReview('c1', TEAM, 'review-1'), reply)
  reply = pending
  assert.equal((await readGmailReview('c1', TEAM, 'review-1'))?.status, 'pending')
})
