// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { serializeConversationDoc } from './conversation-doc'
import { listRow } from './list-row'

import { NOT_IN_A_ROW } from '@/mexerica/chat-list/row-fields'

test('an ordinary question hidden by a queued answer still counts as open for drafts', () => {
  const request = { question: 'Which date?', askedAt: '2026-12-30T12:00:00Z', status: 'open' }
  const row = serializeConversationDoc(
    {
      inputRequests: [
        { ...request, id: 'queued', category: 'preference' },
        { ...request, id: 'closed', category: 'preference', status: 'answered' },
        { ...request, id: 'secret', category: 'credential' },
      ],
    },
    new Set(['queued']),
  )

  expect(row.openAnswerRequestIds).toEqual(['queued'])
  expect(row.inputRequests).toMatchObject([{ id: 'secret' }])
})

test('a list row carries the task report and when it was filed', () => {
  const at = new Date('2026-12-30T12:00:00Z')
  const row = listRow(
    serializeConversationDoc({ taskReport: { id: 'r', status: 'ready', summary: 's', at } }),
  )

  expect(JSON.parse(JSON.stringify(row.taskReport))).toMatchObject({
    status: 'ready',
    at: '2026-12-30T12:00:00.000Z',
  })
  expect(Object.keys(NOT_IN_A_ROW).some((field) => field.startsWith('taskReport'))).toBe(false)
})

test('what a move replaced stays on the server', () => {
  const doc = serializeConversationDoc({
    runtimeMigration: { previous: { workspace: { path: '/Users/ana/private' } } },
  })

  expect(doc).not.toHaveProperty('runtimeMigration')
})

test('a list row says a step expired without an answer, and nothing about the step', () => {
  const card = { waitId: 'w', toolCallId: 'c', toolName: 'Bash', actorUserId: 'u' }
  const row = (status: string) =>
    listRow(serializeConversationDoc({ approvalCards: [{ ...card, status }] }))

  expect(row('timed_out')).toMatchObject({ expiredApproval: true })
  expect(row('timed_out').approvalCards).toBeUndefined()
  expect(row('answered').expiredApproval).toBeUndefined()
})
