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
import { BotDispatchTransientError } from './idempotency'
import { dispatchTurnToBot } from './session'

import type { BotTurnDeps } from './session'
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

  test('synchronous no-Redis dispatchTurnToBot enforces deferRequeue and lock-scoped revalidation without ever writing pending-messages', async () => {
    const bot: AgentConversation = {
      ...SESSION,
      sessionId: 'bot-qa',
      avatar: '05-rembrandt',
      agentRuntime: 'claude-code',
    }
    let sessionBusy = true
    let runtimeRefuses = false
    let syncAuthAllowed = true
    let agentRuns = 0
    let releasedDeliveries = 0
    let releasedSessionDeliveries = 0

    installTurnRunner({
      claimAgentRunForSession: () =>
        Promise.resolve(
          sessionBusy
            ? null
            : () => {
                return
              },
        ),
      claimAgentRunOrEnqueue: () => {
        claimOrEnqueueCalls += 1

        return Promise.resolve({ mode: 'queued' as const })
      },
      runAgentForTrigger: () => {
        if (runtimeRefuses) {
          return Promise.reject(new AppError(503, 'server_draining', 'Server is draining'))
        }
        agentRuns += 1

        return Promise.resolve({ status: 'completed', finishReason: 'end_turn' })
      },
    })

    const makeSyncDeps = (): Partial<BotTurnDeps> => ({
      checkCredentialAllowed: () => Promise.resolve(true),
      findAcceptedDelivery: () => Promise.resolve(null),
      findAdmittedDelivery: () => Promise.resolve(null),
      claimDelivery: () => Promise.resolve({ kind: 'claimed' as const, leaseToken: 'dl-1' }),
      renewLease: () => Promise.resolve(true),
      releaseDelivery: () => {
        releasedDeliveries += 1

        return Promise.resolve()
      },
      markDispatched: () => Promise.resolve(true),
      claimSessionDelivery: () => Promise.resolve({ kind: 'claimed' as const, leaseToken: 'sd-1' }),
      markSessionDeliveryAdmitted: () => Promise.resolve(true),
      releaseSessionDelivery: () => {
        releasedSessionDeliveries += 1

        return Promise.resolve()
      },
      ensureLinkedSession: () => Promise.resolve({ kind: 'ok' as const, session: SESSION }),
      revalidateSyncTurn: () => Promise.resolve(syncAuthAllowed),
      enqueueTurn: undefined,
      startTurn: (...args) => startConversationTurn(...args),
    })

    const baseInput = {
      provider: 'github' as const,
      deliveryId: 'del-sync-1',
      resourceKey: 'github/77/900/56',
      resource: {
        key: 'github/77/900/56',
        provider: 'github' as const,
        integrationId: '77',
        resourceId: '900/56',
        repository: 'acme/app',
        number: 56,
        title: 'PR #56',
        state: 'open',
        url: 'https://github.com/acme/app/pull/56',
      },
      bot,
      verifiedActorUserId: SESSION.userId,
      externalActor: {
        provider: 'github' as const,
        providerUserId: '5001',
        login: 'alice',
        installationId: 77,
        repository: 'acme/app',
      },
      sessionTitle: 'PR #56',
      promptText: 'fenced sync prompt',
    }

    // 1. Busy session without Redis: aborts transiently (503), NEVER queues in pending-messages!
    await expect(dispatchTurnToBot({ ...baseInput, deps: makeSyncDeps() })).rejects.toBeInstanceOf(
      BotDispatchTransientError,
    )
    expect(claimOrEnqueueCalls).toBe(0)
    expect(agentRuns).toBe(0)
    expect(releasedDeliveries).toBe(1)
    expect(releasedSessionDeliveries).toBe(1)
    expect(await hasPendingUserMessages(SESSION.userId, SESSION.sessionId)).toBe(false)

    // 2. Runtime refusal without Redis: aborts transiently (503), NEVER calls requeueTurnQueue or pending-messages!
    sessionBusy = false
    runtimeRefuses = true
    await expect(dispatchTurnToBot({ ...baseInput, deps: makeSyncDeps() })).rejects.toBeInstanceOf(
      BotDispatchTransientError,
    )
    expect(requeueCalls).toBe(0)
    expect(agentRuns).toBe(0)
    expect(await hasPendingUserMessages(SESSION.userId, SESSION.sessionId)).toBe(false)

    // 3. Authorization revoked before acquiring lock: returns actor_denied cleanly without running a turn or posting confirmation!
    runtimeRefuses = false
    syncAuthAllowed = false
    const revoked = await dispatchTurnToBot({ ...baseInput, deps: makeSyncDeps() })

    expect(revoked).toEqual({ dispatched: false, commentNeeded: false, reason: 'actor_denied' })
    expect(agentRuns).toBe(0)

    // 4. Valid auth + free session runs synchronously under lock and dispatches cleanly.
    syncAuthAllowed = true
    const ok = await dispatchTurnToBot({ ...baseInput, deps: makeSyncDeps() })

    expect(ok).toMatchObject({
      dispatched: true,
      sessionId: SESSION.sessionId,
      commentNeeded: true,
    })
    expect(agentRuns).toBe(1)
  })
})
