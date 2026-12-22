import assert from 'node:assert/strict'
import test from 'node:test'

import { resolveInboxTarget } from './inboxResolve.ts'

import type { InboxQuestion } from '../../views/inbox/inboxItems.ts'

const row = (id: string, extra: Record<string, unknown> = {}, sessionId = 's') =>
  ({ conversation: { sessionId }, request: { id, ...extra } }) as unknown as InboxQuestion
const approval = (toolCallId: string, timedOut = false) =>
  row(`tool-approval:w-${toolCallId}`, {
    category: 'tool-approval',
    toolCallId,
    approvalTimedOut: timedOut,
  })

test('an approval is found by its tool call among the approval rows', () => {
  const rows = [row('c1', { category: 'approval' }), approval('c1'), approval('c2')]
  const found = resolveInboxTarget(rows, { kind: 'approval', toolCallId: 'c1' }, 's')

  assert.equal(found.kind === 'inbox' && found.row, rows[1])
  assert.equal(found.kind === 'inbox' && found.expired, false)
})

test('a timed out approval is found, and expired', () => {
  const found = resolveInboxTarget(
    [approval('c1', true)],
    { kind: 'approval', toolCallId: 'c1' },
    's',
  )

  assert.equal(found.kind === 'inbox' && found.expired, true)
})

test('a question is found by its request id, never an approval row', () => {
  const rows = [approval('q1'), row('q1', { category: 'approval' })]
  const found = resolveInboxTarget(rows, { kind: 'question', toolCallId: 'q1' }, 's')

  assert.equal(found.kind === 'inbox' && found.row, rows[1])
  assert.deepEqual(
    resolveInboxTarget([approval('q1')], { kind: 'question', toolCallId: 'q1' }, 's'),
    {
      kind: 'transcript',
    },
  )
})

test('a row the Inbox does not have goes to the transcript, and loading rows wait', () => {
  assert.deepEqual(
    resolveInboxTarget([approval('c9')], { kind: 'approval', toolCallId: 'c1' }, 's'),
    {
      kind: 'transcript',
    },
  )
  assert.deepEqual(resolveInboxTarget(null, { kind: 'approval', toolCallId: 'c1' }, 's'), {
    kind: 'waiting',
  })
})

test('the same tool call in another conversation of the team is never the one chosen', () => {
  const other = row('tool-approval:w-c1', { category: 'tool-approval', toolCallId: 'c1' }, 'other')
  const mine = approval('c1')

  const found = resolveInboxTarget([other, mine], { kind: 'approval', toolCallId: 'c1' }, 's')

  assert.equal(found.kind === 'inbox' && found.row, mine)
  assert.deepEqual(resolveInboxTarget([other], { kind: 'approval', toolCallId: 'c1' }, 's'), {
    kind: 'transcript',
  })
})
