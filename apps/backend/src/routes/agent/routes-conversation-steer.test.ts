// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import '@/routes/agent'

import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useConversationComputer } from '@/lib/test/doubles/conversation-computer'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useSessionExecutionState } from '@/lib/test/doubles/session-execution-state'
import { useSteerClaim } from '@/lib/test/doubles/steer-claim'

import { AppError, errorHandler } from '@/lib/errors'

import { agent } from './router'

import type * as dbActual from '@/lib/db'

const teamId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const userId = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const conversation = { sessionId: 'steer-1', userId, teamId, title: 'Chat' }
let waiting: Record<string, unknown>[] = []
let asked: Record<string, unknown>[] = []
const removed: string[] = []
let refuse = false
const pulled: unknown[] = []

/** Whether the request comes from the owner's signed-in app, or from a token without a session. */
let signedIn = false
let turnKey: string | undefined
const steerProof: (true | undefined)[] = []
const passResets: unknown[] = []
const unstamped: unknown[] = []

useIdentity({
  authenticateToken: async () => ({
    user: { id: userId },
    ...(signedIn ? { sessionId: 'app-session' } : {}),
  }),
  getTeamMembership: async () => ({ role: 'MEMBER' }),
})
useAgentDb({
  getReadableConversation: async () =>
    ({ ...conversation, claudeCodePreviewContext: { activeTurnKey: turnKey } }) as never,
  getConversationBySessionId: async () => ({ ...conversation, inputRequests: asked }) as never,
})
useConversationComputer({ canReplyIn: async () => true })
useAgentRunStore({ getActiveAgentRunForSession: async () => null })
useSessionExecutionState({
  conversationExecutionState: async () => ({ state: 'active', actions: { steer: true } }),
  steerConversationRuntime: async (_conversation, steer) => {
    if (refuse) throw new AppError(409, 'runtime_steering_unavailable', 'No running turn')

    steerProof.push(steer.typedInApp)

    return steer.text
  },
})
useSteerClaim({
  reserveForSteer: async (_conversation, _userId, queuedId) => {
    const message = waiting.find((entry) => entry.id === queuedId)

    if (!message) throw new AppError(404, 'not_found', 'This message is no longer waiting')

    return {
      message: message as never,
      messageId: 'steer-1',
      release: async () => true,
      retire: async () => {
        removed.push(queuedId)

        return true
      },
    }
  },
})
useDb({
  db: () => ({
    collection: () => ({
      // The open request, read before it is closed.
      findOne: async (filter: Record<string, unknown>) => ({
        inputRequests: [{ id: filter['inputRequests.id'], question: 'Q' }],
      }),
      updateOne: async (
        filter: unknown,
        update: {
          $pull?: { inputRequests?: unknown }
          $unset?: Record<string, unknown>
          $set?: Record<string, unknown>
        },
      ) => {
        if (update.$set?.['mexericaBotPass.passes'] === 0) passResets.push(filter)
        if (update.$unset) unstamped.push({ filter, unset: Object.keys(update.$unset) })
        else pulled.push(update.$pull?.inputRequests)

        return { matchedCount: 1 }
      },
    }),
  }),
})

const app = new Hono().route('/agent', agent).onError(errorHandler)
const steer = (body: Record<string, unknown>) =>
  app.request(`/agent/conversations/steer-1/steer?teamId=${teamId}`, {
    method: 'POST',
    headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

beforeEach(() => {
  waiting = []
  asked = [{ id: 'decision-1' }]
  pulled.length = 0
  unstamped.length = 0
  signedIn = false
  turnKey = undefined
  steerProof.length = 0
  passResets.length = 0
  removed.length = 0
  refuse = false
})

test('a waiting decision answer steered in resolves its request', async () => {
  waiting = [
    { id: 'q1', source: 'app', actorUserId: userId, chat: { decisionReplyTo: 'decision-1' } },
  ]
  const res = await steer({ text: 'yes', queuedId: 'q1' })

  expect(res.status).toBe(200)
  expect(pulled).toEqual([{ id: 'decision-1' }])
})

test('a waiting message that answers nothing resolves no request', async () => {
  waiting = [{ id: 'q1', source: 'app', actorUserId: userId }]
  const res = await steer({ text: 'also this', queuedId: 'q1' })

  expect(res.status).toBe(200)
  expect(pulled).toEqual([])
})

test('a steer typed straight in, not taken from the queue, resolves no request', async () => {
  const res = await steer({ text: 'also this' })

  expect(res.status).toBe(200)
  expect(pulled).toEqual([])
})

test('a Mexerica Plugins card steered a free reply stays open; only its option, alone, closes it', async () => {
  asked = [{ id: 'decision-1', options: ['Not now'], mexericaConnect: {} }]
  const queued = (parts: unknown[]) => ({
    id: 'q1',
    source: 'app',
    actorUserId: userId,
    chat: { decisionReplyTo: 'decision-1', message: { id: 'm', role: 'user', parts } },
  })
  const file = { type: 'file', mediaType: 'image/png', url: 'data:,' }

  waiting = [queued([{ type: 'text', text: 'I connected it' }])]
  expect((await steer({ text: 'I connected it', queuedId: 'q1' })).status).toBe(200)
  waiting = [queued([{ type: 'text', text: 'Not now' }, file])]
  expect((await steer({ text: 'Not now', queuedId: 'q1' })).status).toBe(200)
  waiting = [queued([{ type: 'text', text: 'I connected it' }])]
  expect((await steer({ text: 'Not now', queuedId: 'q1' })).status).toBe(200)
  waiting = [queued([{ type: 'text', text: 'Not now' }])]
  expect(
    (await steer({ text: 'Not now', groupId: '64b5f1c2e4b0a1d2c3e4f5c9', queuedId: 'q1' })).status,
  ).toBe(200)
  expect(pulled).toEqual([])
  waiting = [queued([{ type: 'text', text: 'Not now' }])]
  expect((await steer({ text: 'Not now', queuedId: 'q1' })).status).toBe(200)
  expect(pulled).toEqual([{ id: 'decision-1' }])
})

test('a waiting message leaves the queue once its steer is accepted', async () => {
  waiting = [{ id: 'q1', source: 'app', actorUserId: userId }]
  await steer({ text: 'also this', queuedId: 'q1' })

  expect(removed).toEqual(['q1'])
})

test('a refused steer leaves the waiting message queued', async () => {
  waiting = [{ id: 'q1', source: 'app', actorUserId: userId }]
  refuse = true
  const res = await steer({ text: 'also this', queuedId: 'q1' })

  expect(res.status).toBe(409)
  expect(removed).toEqual([])
})

test('text steered in by a token without an app session takes the stamp of the running turn away', async () => {
  expect((await steer({ text: 'envie o relatório' })).status).toBe(200)
  expect(unstamped).toEqual([
    {
      filter: { sessionId: 'steer-1' },
      unset: [
        'claudeCodePreviewContext.ownerRequestId',
        'claudeCodePreviewContext.directTurnNonce',
      ],
    },
  ])
})

test('text the owner types in the signed-in app is steered in with the stamp kept', async () => {
  signedIn = true
  expect((await steer({ text: 'e inclua o resumo' })).status).toBe(200)
  expect(unstamped).toEqual([])
})

test('a waiting send without proof of an app session, pushed in by the signed-in owner, takes the stamp away and still goes in', async () => {
  signedIn = true
  waiting = [{ id: 'q1', source: 'app', actorUserId: userId, chat: {} }]
  expect((await steer({ text: 'envie o relatório', queuedId: 'q1' })).status).toBe(200)
  expect(removed).toEqual(['q1'])
  expect(unstamped).toHaveLength(1)
})

test('a waiting send the server recorded as typed in the signed-in app is pushed in with the stamp kept', async () => {
  signedIn = true
  waiting = [{ id: 'q1', source: 'app', actorUserId: userId, chat: { signedIn: true } }]
  expect((await steer({ text: 'e inclua o resumo', queuedId: 'q1' })).status).toBe(200)
  expect(removed).toEqual(['q1'])
  expect(unstamped).toEqual([])
})

test('proof on a waiting send does not help a request that has no app session itself', async () => {
  waiting = [{ id: 'q1', source: 'app', actorUserId: userId, chat: { signedIn: true } }]
  expect((await steer({ text: 'e inclua o resumo', queuedId: 'q1' })).status).toBe(200)
  expect(unstamped).toHaveLength(1)
})

test('steering resets the pass only for typed text proven by the signed-in app', async () => {
  const enabled = config.mexericaBotQuestions.enabled

  try {
    config.mexericaBotQuestions.enabled = true
    turnKey = 'active-turn'
    const sent = { text: 'Continue', typedInApp: true }

    expect((await steer(sent)).status).toBe(200)
    expect(passResets).toEqual([])
    signedIn = true
    waiting = [{ id: 'q1', source: 'app', actorUserId: userId, chat: { signedIn: true } }]
    expect((await steer({ ...sent, queuedId: 'q1' })).status).toBe(200)
    expect(passResets).toEqual([])
    expect((await steer(sent)).status).toBe(200)
    expect(steerProof).toEqual([undefined, undefined, true])
    expect(passResets).toEqual([
      {
        sessionId: 'steer-1',
        'claudeCodePreviewContext.activeTurnKey': 'active-turn',
        mexericaBotPass: { $exists: true },
      },
    ])
  } finally {
    config.mexericaBotQuestions.enabled = enabled
  }
})
