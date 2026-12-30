// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { renderInjectedUserMessages } from '@/lib/agent/pending-message-render'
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
const secondLabel = 'mexerica:answer:3:1:request-two'
let labels: Map<string, string>

useModels({
  fileTransferGroups: () => ({
    findOne: async (filter: Filter<FileTransferGroup>) => {
      lookups.push(filter)

      if (!(filter._id instanceof ObjectId)) return null
      const id = filter._id.toHexString()

      return filter.label === labels.get(id) ? { groupId: id } : null
    },
  }),
})
useFileTransferService({
  getTransferGroup: async (_scope, groupId) => ({
    direction: 'upload',
    groupId,
    status: 'ready',
    files: [{ fileName: 'imagem.png', size: groupId === one ? 2048 : 4096, status: 'ready' }],
  }),
})
useIdentity({
  getTeamMembership: async (user: string) => user === 'owner',
})
const { validateAnswerAttachments } = await import('./validate')
const { decisionAnswerMessage, withAnswerAttachments } = await import('./wake')
const { answerDecision } = await import('@/lib/agent/decision-answer')

beforeEach(() => {
  lookups = []
  labels = new Map([
    [one, secondLabel],
    [two, secondLabel],
  ])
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
      label: secondLabel,
      direction: 'upload',
    },
    { label: secondLabel },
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
  const text = part?.type === 'text' ? part.text : ''

  expect(text).toContain(
    `Question 2 attachment 1 is in transfer group ${two}. If the answer uses [Image #1]`,
  )
  expect(text).toContain(
    `Question 2 attachment 2 is in transfer group ${one}. If the answer uses [Image #2]`,
  )
})

test('a file prepared for a different card, revision or question is refused', async () => {
  for (const label of [
    'mexerica:answer:3:1:request-one',
    'mexerica:answer:2:1:request-two',
    'mexerica:answer:3:0:request-two',
  ]) {
    labels.set(one, label)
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

test('identically named images keep their group and question in the Agent message and history', async () => {
  labels.set(two, 'mexerica:answer:3:0:request-two')
  const args = {
    ...expected,
    request: {
      ...question,
      questions: [
        { question: 'Logo?', options: [] },
        { question: 'Reference?', options: [] },
      ],
    },
  }
  const rows = await validateAnswerAttachments({
    ...args,
    answer: { questions: [{ attachments: [two] }, { attachments: [one] }] },
  })

  expect(rows).toMatchObject([
    { index: 0, part: { groupId: two, files: [{ fileName: 'imagem.png', size: 4096 }] } },
    { index: 1, part: { groupId: one, files: [{ fileName: 'imagem.png', size: 2048 }] } },
  ])
  await expect(
    validateAnswerAttachments({
      ...args,
      answer: { questions: [{ attachments: [one] }, { attachments: [two] }] },
    }),
  ).rejects.toThrow()

  const delivered = await decisionAnswerMessage(
    {
      id: 'answer',
      renderedText:
        'Answer:\n- Logo? → (files attached)\n- Reference? → (files attached)\nContinue.',
      source: 'agent.resource',
      receivedAt: '',
      actorUserId: 'owner',
      answerSessionId: conversation.sessionId,
      answerAttachments: rows,
      metadata: {
        version: 1,
        sender: { type: 'user', id: 'owner', displayName: 'Owner' },
        source: 'nuphos',
        sentAt: '2026-01-01T00:00:00.000Z',
        answeredCard: { options: [[], []] },
      },
    },
    conversation,
    'owner',
  )

  const part = delivered.parts[0]
  const text = part?.type === 'text' ? part.text : ''

  expect(text).toContain(`Question 1 attachment 1 is in transfer group ${two}.`)
  expect(text).toContain(`Question 2 attachment 1 is in transfer group ${one}.`)
  expect(delivered.metadata).toMatchObject({
    answeredCard: {
      files: [
        { index: 0, groupId: two, fileName: 'imagem.png' },
        { index: 1, groupId: one, fileName: 'imagem.png' },
      ],
    },
  })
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

test('a direct turn can carry a queued photo answer without changing its retry payload', async () => {
  const pending = {
    id: 'answer',
    renderedText: 'Continue.',
    source: 'agent.resource' as const,
    receivedAt: '',
    actorUserId: 'owner',
    answerSessionId: conversation.sessionId,
    answerAttachments: await validateAnswerAttachments(expected),
  }
  const readable = await withAnswerAttachments(pending, conversation, 'owner')
  const refused = await withAnswerAttachments(pending, conversation, 'guest')

  expect(renderInjectedUserMessages([readable])).toContain(
    `Question 2 attachment 1 is in transfer group ${one}`,
  )
  expect(renderInjectedUserMessages([refused])).not.toContain(one)
  expect(pending.renderedText).toBe('Continue.')
})
