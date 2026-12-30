// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { beforeEach, expect, test } from 'bun:test'

import { useModels } from '@/lib/test/doubles/models'
import { useFileTransferService } from '@/lib/test/doubles/file-transfer-service'
import { useIdentity } from '@/lib/test/doubles/identity'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { InputRequest } from '@/lib/agent/db/pending-decision'
import type { Filter } from 'mongodb'
import type { FileTransferGroup } from '@/models'

const teamId = 'a'.repeat(24)
const one = '1'.repeat(24)
const two = '2'.repeat(24)
const question = {
  id: 'request-two',
  category: 'preference',
  question: 'Which color and what is the reference?',
  options: [],
  revision: 3,
  questions: [
    { question: 'Color?', options: ['Blue'] },
    { question: 'Reference?', options: [] },
  ],
  status: 'open',
} as unknown as InputRequest
const conversation = {
  sessionId: 'conversation',
  teamId,
  userId: 'owner',
  generalAccess: 'none',
} as AgentConversation
const expected = {
  conversation,
  request: question,
  actorId: 'owner',
  teamId,
  expectedRevision: 3,
  answer: { questions: [{ choices: ['Blue'] }, { attachments: [one] }] },
}
let lookups: Filter<FileTransferGroup>[] = []
let expectedLabel = ''

useModels({
  fileTransferGroups: () => ({
    findOne: async (filter: Filter<FileTransferGroup>) => {
      lookups.push(filter)

      return filter.label === expectedLabel ? { groupId: one } : null
    },
  }),
})
useFileTransferService({
  getTransferGroup: async (_scope, groupId) => ({
    direction: 'upload',
    groupId,
    status: 'ready',
    files: [{ fileName: 'reference.png', size: 2048, status: 'ready' }],
  }),
})
useIdentity({
  getTeamMembership: async (user: string) => user === 'owner',
})
const { validateAnswerAttachments } = await import('./validate')
const { decisionAnswerMessage } = await import('./wake')
const { answerDecision } = await import('@/lib/agent/decision-answer')

beforeEach(() => {
  lookups = []
  expectedLabel = 'mexerica:answer:3:1:request-two'
})

test('the uploaded image resolves only as the file answer to the second question', async () => {
  const rows = await validateAnswerAttachments({
    ...expected,
    answer: {
      questions: [
        { choices: ['Blue'] },
        { text: 'Use the cut of [Image #1] and the color of [Image #2].', attachments: [two, one] },
      ],
    },
  })

  expect(rows).toMatchObject([
    { index: 1, part: { groupId: two } },
    { index: 1, part: { groupId: one } },
  ])
  expect(lookups).toMatchObject([
    {
      teamId: expect.anything(),
      userId: 'owner',
      sessionId: 'conversation',
      expiresAt: { $gt: expect.any(Date) },
      status: 'ready',
      label: expectedLabel,
      direction: 'upload',
    },
    { label: expectedLabel },
  ])
  const delivered = await decisionAnswerMessage(
    {
      id: 'answer',
      renderedText:
        'Answer:\n- Color? → Blue\n- Reference? → Use the cut of [Image #1] and the color of [Image #2].\nContinue.',
      source: 'agent.resource',
      receivedAt: '',
      actorUserId: 'owner',
      answerSessionId: conversation.sessionId,
      answerAttachments: rows,
    },
    conversation,
    'owner',
  )

  const part = delivered.parts[0]

  expect(part?.type).toBe('text')
  const notice = part?.type === 'text' ? part.text : ''

  expect(notice).toContain(
    `Question 2 attachment 1 is in transfer group ${two}. If the answer uses [Image #1]`,
  )
  expect(notice).toContain(
    `Question 2 attachment 2 is in transfer group ${one}. If the answer uses [Image #2]`,
  )
})

test('a file prepared for a different card, revision or question is refused', async () => {
  for (const label of [
    'mexerica:answer:3:1:request-one',
    'mexerica:answer:2:1:request-two',
    'mexerica:answer:3:0:request-two',
  ]) {
    expectedLabel = label
    await expect(validateAnswerAttachments(expected)).rejects.toThrow()
  }
})

test('an unanswered question keeps the card open before any file lookup', async () => {
  await expect(
    answerDecision({
      ...expected,
      actor: { id: 'owner', displayName: 'Owner' },
      conversation: { ...conversation, inputRequests: [question] },
      requestId: question.id,
      answer: { questions: [{}, { attachments: [one] }] },
    }),
  ).rejects.toThrow('Answer every question before submitting')
  expect(lookups).toEqual([])
})

test('another owner, a shared conversation, choice files and stale revisions cannot trigger a file lookup', async () => {
  for (const change of [
    { actorId: 'guest' },
    { conversation: { ...conversation, participantIds: ['guest'] } },
    { expectedRevision: 2 },
    { request: { ...question, expiresAt: new Date(0) } },
    { request: { ...question, category: 'credential' } as InputRequest },
    { answer: { questions: [{ attachments: [two] }, { attachments: [one] }] } },
  ])
    await expect(validateAnswerAttachments({ ...expected, ...change })).rejects.toThrow()
  expect(lookups).toEqual([])
})

test('a queued answer cannot reveal the group after losing the private scope', async () => {
  const rows = await validateAnswerAttachments(expected)
  const delivered = await decisionAnswerMessage(
    {
      id: 'answer',
      renderedText: 'Continue.',
      source: 'agent.resource',
      receivedAt: '',
      actorUserId: 'owner',
      answerSessionId: conversation.sessionId,
      answerAttachments: rows,
    },
    { ...conversation, generalAccess: 'view' },
    'owner',
  )

  expect(delivered.parts).toMatchObject([
    { type: 'text', text: expect.stringContaining('no longer available') },
  ])
  expect(JSON.stringify(delivered)).not.toContain(one)
})
