// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { serializeConversationDoc } from './transcript'

const askedAt = (hour: number) => new Date(`2026-10-27T0${String(hour)}:00:00Z`)

test('responses carry every open request, oldest first', () => {
  const body = serializeConversationDoc({
    sessionId: 's1',
    inputRequests: [
      {
        id: 'q2',
        category: 'preference',
        question: 'Palette?',
        askedAt: askedAt(2),
        status: 'open',
      },
      {
        id: 'q0',
        category: 'preference',
        question: 'Done',
        askedAt: askedAt(0),
        status: 'answered',
      },
      { id: 'q1', category: 'approval', question: 'Merge?', askedAt: askedAt(1), status: 'open' },
    ],
  })

  expect((body.inputRequests as { id: string }[]).map((request) => request.id)).toEqual([
    'q1',
    'q2',
  ])
  expect(body).not.toHaveProperty('pendingDecision')
})

test('a request carries its revision, also before any change, and never the points of its run', () => {
  const asked = {
    category: 'approval',
    question: 'Send?',
    askedAt: askedAt(1),
    status: 'open',
    runStopPoints: ['Pay a bill'],
  }
  const body = serializeConversationDoc({
    sessionId: 's1',
    inputRequests: [
      { ...asked, id: 'q1' },
      { ...asked, id: 'q2', askedAt: askedAt(2), revision: 3 },
    ],
    claudeCodePreviewContext: { cwd: '/w', runStopPoints: ['Pay a bill'] },
  })

  expect(body.inputRequests).toMatchObject([
    { id: 'q1', revision: 0 },
    { id: 'q2', revision: 3 },
  ])
  expect(body.claudeCodePreviewContext).toEqual({ cwd: '/w' })
  expect(JSON.stringify(body)).not.toContain('Pay a bill')
})

test('the field kept before request lists is never sent, and nothing open sends no requests', () => {
  const legacy = serializeConversationDoc({
    sessionId: 's1',
    pendingDecision: {
      category: 'approval',
      question: 'Merge?',
      toolCallId: 'q1',
      askedAt: askedAt(1),
    },
  })

  expect(legacy).not.toHaveProperty('inputRequests')
  expect(legacy).not.toHaveProperty('pendingDecision')

  const resolved = serializeConversationDoc({
    sessionId: 's1',
    inputRequests: [
      {
        id: 'q0',
        category: 'approval',
        question: 'Done',
        askedAt: askedAt(0),
        status: 'dismissed',
      },
    ],
  })

  expect(resolved).not.toHaveProperty('inputRequests')
  expect(resolved).not.toHaveProperty('pendingDecision')
})

test('a question a queued message answers is no longer listed as open, so the badge clears', () => {
  const question = {
    category: 'preference',
    question: 'Public?',
    askedAt: askedAt(1),
    status: 'open',
  }
  const body = serializeConversationDoc(
    {
      sessionId: 's1',
      inputRequests: [
        { ...question, id: 'q1' },
        { ...question, id: 'q2' },
      ],
    },
    new Set(['q1']),
  )

  expect((body.inputRequests as { id: string }[]).map((request) => request.id)).toEqual(['q2'])
  const all = serializeConversationDoc(
    { sessionId: 's1', inputRequests: [{ ...question, id: 'q1' }] },
    new Set(['q1']),
  )

  expect(all.inputRequests).toBeUndefined()
  expect(all.pendingDecision).toBeUndefined()
})

test("a request for the member's own credential reaches clients with its exact target", () => {
  const credentials = [{ provider: 'personal' as const, id: 'github' as const }]
  const body = serializeConversationDoc({
    sessionId: 's1',
    inputRequests: [
      {
        id: 'q1',
        category: 'integration',
        question: 'Select your own GitHub',
        credentials,
        askedAt: askedAt(1),
        status: 'open',
      },
    ],
  })

  expect((body.inputRequests as { credentials?: unknown }[])[0]?.credentials).toEqual(credentials)
})

test('an answer its turn is delivering shows no waiting note', () => {
  const waiting = (requestId: string, deliveringAt?: Date) => ({
    requestId,
    cause: 'offline',
    at: askedAt(1),
    ...(deliveringAt ? { deliveringAt } : {}),
    message: { renderedText: 'Yes', answers: { id: requestId } },
  })
  const body = serializeConversationDoc({
    sessionId: 's1',
    runtimeLabel: 'Mac mini',
    waitingAnswers: [waiting('q1'), waiting('q2', askedAt(2))],
  })

  expect(body.waitingAnswers).toEqual([
    { requestId: 'q1', note: 'Answered · waiting for Mac mini (offline)' },
  ])
  const delivering = serializeConversationDoc({
    sessionId: 's1',
    waitingAnswers: [waiting('q1', askedAt(2))],
  })

  expect(delivering).not.toHaveProperty('waitingAnswers')
})

test('internal Slack decision refs are stripped from public conversation responses, and the revision is sent', () => {
  const body = serializeConversationDoc({
    sessionId: 's1',
    inputRequests: [
      {
        id: 'q1',
        category: 'preference',
        question: 'Deploy?',
        options: ['Yes', 'No'],
        revision: 2,
        slackPublishPending: true,
        slackMessages: [{ workspaceId: 'T1', channel: 'C1', ts: '1700.1', threadTs: '1700.0' }],
        askedAt: askedAt(1),
        status: 'open',
      },
    ],
  })
  const [serialized] = body.inputRequests as Record<string, unknown>[]

  expect(serialized?.id).toBe('q1')
  expect(serialized).not.toHaveProperty('slackMessages')
  expect(serialized).not.toHaveProperty('slackPublishPending')
  expect(serialized?.revision).toBe(2)
})
