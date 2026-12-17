import { DelayedError } from 'bullmq'
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { runTurn, startConversationTurn } from '@/lib/agent/conversation-turn'
import { systemSender } from '@/lib/agent/message-metadata'
import { buildPendingUserMessage, hasPendingUserMessages } from '@/lib/agent/pending-messages'
import { runResourceJob } from '@/lib/agent/resource-window'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { AppError } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRedis } from '@/lib/test/doubles/redis'
import { useSessionReleased } from '@/lib/test/doubles/session-released'

import { TurnRequeueDeferredError } from './deferred-requeue'

import type { AgentConversation } from '@/lib/agent/db'
import type { ResourceTurn } from '@/lib/agent/resource-webhook'

const SESSION: AgentConversation = {
  sessionId: 'work-defer-1',
  userId: 'owner-1',
  teamId: 'team-1',
  title: 'PR #56',
  firstMessage: '',
  messageCount: 0,
  createdAt: new Date(),
  lastActiveAt: new Date(),
  webhookDispatched: true,
}

let requeueCalls = 0
let claimOrEnqueueCalls = 0
let deletedRedisKeys: string[] = []

useDb({ db: () => ({ collection: () => ({ findOne: () => Promise.resolve(null) }) }) })
useIdentity({ signNuphosToken: () => 'test-token' })
useAgentDb({
  agentMessages: () => ({
    findOne: () => Promise.resolve(null),
    find: () => ({ toArray: () => Promise.resolve([]) }),
  }),
  getConversationBySessionId: () => Promise.resolve(SESSION),
  getConversationWithMessages: () => Promise.resolve({ conversation: SESSION, messages: [] }),
})
useSessionReleased({
  requeueTurnQueue: () => {
    requeueCalls += 1

    return Promise.resolve()
  },
})
useRedis({
  withRedis: (op) =>
    op({
      eval: () =>
        Promise.resolve([
          JSON.stringify({
            sessionId: SESSION.sessionId,
            resourceId: 'res-1',
            messageId: 'msg-res-1',
            summary: 'GitHub push',
          } satisfies ResourceTurn),
        ]),
      del: (...keys: string[]) => {
        deletedRedisKeys.push(...keys)

        return Promise.resolve(1)
      },
    } as never),
})

beforeEach(() => {
  requeueCalls = 0
  claimOrEnqueueCalls = 0
  deletedRedisKeys = []
})

afterEach(() => {
  resetTurnRunner()
})

describe('deferRequeue — zero fallback into pending-messages / queued-turn on runtime refusal or busy session', () => {
  test('real runTurn with deferRequeue throws TurnRequeueDeferredError on runtime refusal without touching requeueTurnQueue or pending-messages', async () => {
    installTurnRunner({
      claimAgentRunForSession: () =>
        Promise.resolve(() => {
          return
        }),
      claimAgentRunOrEnqueue: () => {
        claimOrEnqueueCalls += 1

        return Promise.resolve({ mode: 'queued' as const })
      },
      runAgentForTrigger: () =>
        Promise.reject(new AppError(503, 'server_draining', 'Server is draining')),
    })

    const pending = {
      ...buildPendingUserMessage({
        renderedText: 'fenced webhook prompt',
        metadata: undefined,
        source: 'agent.resource',
        actorUserId: SESSION.userId,
      }),
      id: 'msg-refusal-1',
    }

    await expect(
      runTurn(
        {
          userId: SESSION.userId,
          teamId: SESSION.teamId!,
          targetSessionId: SESSION.sessionId,
          locale: 'en-US',
          deferRequeue: true,
        },
        SESSION,
        'agent.resource',
        [pending],
      ),
    ).rejects.toBeInstanceOf(TurnRequeueDeferredError)

    expect(requeueCalls).toBe(0)
    expect(await hasPendingUserMessages(SESSION.userId, SESSION.sessionId)).toBe(false)
  })

  test('real startConversationTurn with deferRequeue on busy session throws TurnRequeueDeferredError without calling claimAgentRunOrEnqueue', async () => {
    installTurnRunner({
      claimAgentRunForSession: () => Promise.resolve(null),
      claimAgentRunOrEnqueue: () => {
        claimOrEnqueueCalls += 1

        return Promise.resolve({ mode: 'queued' as const })
      },
      runAgentForTrigger: () => Promise.resolve({ status: 'completed', finishReason: 'end_turn' }),
    })

    await expect(
      startConversationTurn(
        {
          userId: SESSION.userId,
          teamId: SESSION.teamId!,
          targetSessionId: SESSION.sessionId,
          messageId: 'msg-busy-1',
          locale: 'en-US',
          deferRequeue: true,
        },
        SESSION,
        'fenced webhook prompt',
        'agent.resource',
        systemSender('github', 'GitHub'),
      ),
    ).rejects.toBeInstanceOf(TurnRequeueDeferredError)

    expect(claimOrEnqueueCalls).toBe(0)
    expect(await hasPendingUserMessages(SESSION.userId, SESSION.sessionId)).toBe(false)
  })

  test('runResourceJob catches TurnRequeueDeferredError, moves BullMQ job to delayed, and retains batch for retry', async () => {
    const delayedUntil: number[] = []
    const job = {
      data: {
        sessionId: SESSION.sessionId,
        resourceId: 'res-1',
        messageId: 'msg-res-1',
        summary: 'GitHub push',
      },
      moveToDelayed: (ts: number) => {
        delayedUntil.push(ts)

        return Promise.resolve()
      },
    }

    await expect(
      runResourceJob(job, 'tok-res', () =>
        Promise.reject(new TurnRequeueDeferredError(new Error('Runtime busy'), 15_000)),
      ),
    ).rejects.toBeInstanceOf(DelayedError)

    expect(delayedUntil).toHaveLength(1)
    expect(deletedRedisKeys).toEqual([])
  })
})
