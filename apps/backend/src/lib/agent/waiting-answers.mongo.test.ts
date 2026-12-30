// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A waiting answer's claim, pull and release against a real MongoDB.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'
import { useConversationTurn } from '@/lib/test/doubles/conversation-turn'

import { agentConversations } from './db/shared'
import { agentRuns } from './run-admission'
import { deliverWaitingAnswers, forgetDeliveriesInFlight } from './deliver-waiting-answers'
import { systemSender } from './message-metadata'
import { buildPendingUserMessage } from './pending-messages'
import { keepWaitingAnswer } from './waiting-answers'

import type { InputRequest } from './db/pending-decision'
import type { AnswerAttachment } from '@/mexerica/decision-answer-files/validate'

let started: string[] = []
let startedAttachments: (AnswerAttachment[] | undefined)[] = []
// 'stopped': the process stops while the turn is starting; 'refuses': the turn is refused.
let mode: 'runs' | 'stopped' | 'refuses' | 'run-fails' = 'runs'

useConversationTurn({
  startConversationTurn: async (data) => {
    started.push(data.messageId)
    startedAttachments.push(data.answerAttachments)
    if (mode === 'stopped') return new Promise(() => {})
    if (mode === 'refuses') throw new Error('refused')
    if (mode === 'run-fails')
      return { status: 'started', run: Promise.reject(new Error('Thread run failed')) }

    return { status: 'started', run: Promise.resolve(undefined) }
  },
})

const answer = (id: string) => ({
  ...buildPendingUserMessage({
    renderedText: `Answered ${id}`,
    source: 'agent.resource',
    actorUserId: 'owner',
    metadata: systemSender('nuphos:decision', 'Nuphos'),
  }),
  answers: { id, category: 'preference', question: 'Which?', status: 'open' } as InputRequest,
})
const waitingOf = async (sessionId: string) =>
  (await agentConversations().findOne({ sessionId }))?.waitingAnswers ?? []
const settle = () => new Promise((resolve) => setTimeout(resolve, 50))
const waitForClaim = async () => {
  const deadline = performance.now() + 3_000

  while (!started.length && performance.now() < deadline) await settle()

  expect(started).toHaveLength(1)
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('waiting answers on a real database', () => {
  let sessionId = ''

  beforeAll(async () => {
    await connectDb()
  })
  afterAll(async () => {
    await closeDb()
  })
  const arrange = async (id: string, answerAttachments?: AnswerAttachment[]) => {
    sessionId = randomUUID()
    started = []
    startedAttachments = []
    mode = 'runs'
    forgetDeliveriesInFlight()
    await agentConversations().insertOne({
      sessionId,
      userId: 'owner',
      teamId: 'team',
      runtimeId: 'r',
    } as never)
    await keepWaitingAnswer(
      sessionId,
      {
        ...answer(id),
        ...(answerAttachments ? { answerSessionId: sessionId, answerAttachments } : {}),
      },
      'offline',
    )
  }

  test('two concurrent deliveries start exactly one turn, and the answer is pulled after it', async () => {
    await arrange('q1')
    await Promise.all([deliverWaitingAnswers(sessionId), deliverWaitingAnswers(sessionId)])
    await settle()

    expect(started).toHaveLength(1)
    expect(await waitingOf(sessionId)).toEqual([])
  })

  test('an answer is still waiting after the process stopped mid-delivery, and goes out after the lease', async () => {
    const photos: AnswerAttachment[] = ['a'.repeat(24), 'b'.repeat(24)].map((groupId, index) => ({
      index,
      part: {
        type: 'transfer-upload',
        status: 'ready',
        groupId,
        files: [{ fileName: 'imagem.png', size: 1024 + index, status: 'ready' }],
      },
    }))

    await arrange('q1', photos)
    mode = 'stopped'
    void deliverWaitingAnswers(sessionId)
    await waitForClaim()
    // The restart: nothing in memory, the answer claimed by a delivery that never finished.
    forgetDeliveriesInFlight()
    mode = 'runs'
    await deliverWaitingAnswers(sessionId, true)
    expect(started).toHaveLength(1)
    expect(await waitingOf(sessionId)).toHaveLength(1)

    await agentConversations().updateOne(
      { sessionId },
      { $set: { 'waitingAnswers.0.deliveringAt': new Date(Date.now() - 10 * 60_000) } },
    )
    await deliverWaitingAnswers(sessionId, true)
    await settle()
    expect(started).toHaveLength(2)
    expect(startedAttachments).toEqual([photos, photos])
    expect(await waitingOf(sessionId)).toEqual([])
  })

  test('a lease only recovers claims; a failed turn released its answer for the next normal trigger', async () => {
    await arrange('q1')
    mode = 'refuses'
    await deliverWaitingAnswers(sessionId)
    expect(started).toHaveLength(1)

    await deliverWaitingAnswers(sessionId, true)
    expect(started).toHaveLength(1)
    expect(await waitingOf(sessionId)).toMatchObject([{ requestId: 'q1' }])

    mode = 'runs'
    await deliverWaitingAnswers(sessionId)
    await settle()
    expect(started).toHaveLength(2)
    expect(await waitingOf(sessionId)).toEqual([])
  })

  test('a refused turn releases the claim with its cause, and only the claim holder can', async () => {
    await arrange('q1')
    mode = 'refuses'
    await deliverWaitingAnswers(sessionId)
    expect(await waitingOf(sessionId)).toMatchObject([{ requestId: 'q1' }])
    expect((await waitingOf(sessionId))[0]!.deliveringAt).toBeUndefined()

    await agentConversations().updateOne(
      { sessionId },
      { $set: { 'waitingAnswers.0.deliveringAt': new Date() } },
    )
    // A release by a delivery whose claim was taken over leaves the newer claim alone.
    await keepWaitingAnswer(sessionId, answer('q1'), 'auth', undefined, new Date(0))
    expect((await waitingOf(sessionId))[0]).toMatchObject({ cause: 'offline' })
    expect((await waitingOf(sessionId))[0]!.deliveringAt).toBeInstanceOf(Date)
  })

  test('a lapsed claim waits while a turn of the agent runs, then goes out once it ends', async () => {
    await arrange('q1')
    mode = 'stopped'
    void deliverWaitingAnswers(sessionId)
    await waitForClaim()
    forgetDeliveriesInFlight()
    mode = 'runs'
    await agentConversations().updateOne(
      { sessionId },
      { $set: { 'waitingAnswers.0.deliveringAt': new Date(Date.now() - 10 * 60_000) } },
    )
    agentRuns.set('live', {
      key: 'live',
      streamId: 'live',
      sessionId,
      userId: 'owner',
      createdAt: 1,
      done: false,
    } as never)
    await deliverWaitingAnswers(sessionId)
    expect(started).toHaveLength(1)
    expect(await waitingOf(sessionId)).toHaveLength(1)

    agentRuns.delete('live')
    await deliverWaitingAnswers(sessionId)
    await settle()
    expect(started).toHaveLength(2)
    expect(await waitingOf(sessionId)).toEqual([])
  })

  test('a run that fails for a reason of its own is pulled once and never retried', async () => {
    await arrange('q1')
    mode = 'run-fails'
    await deliverWaitingAnswers(sessionId)
    await settle()
    expect(await waitingOf(sessionId)).toEqual([])

    await deliverWaitingAnswers(sessionId)
    expect(started).toHaveLength(1)
  })
})
