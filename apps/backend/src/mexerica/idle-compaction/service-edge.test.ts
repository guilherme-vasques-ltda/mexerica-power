import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { processDueIdleCompactions } from './service'

import type { IdleCompactionIntent } from './store'
import type { AgentConversation } from '@/lib/agent/db'
import type { TriggerRunParams } from '@/lib/agent/turn-runner'

const T0 = new Date('2026-12-19T02:00:00.000Z')
const after = (ms: number) => new Date(T0.getTime() + ms)

function makeIntent(overrides: Partial<IdleCompactionIntent> = {}): IdleCompactionIntent {
  return {
    _id: new ObjectId(),
    sessionId: 'sess-1',
    userId: 'user-1',
    teamId: 'team-1',
    turnId: 'turn-1',
    source: 'cron_trigger',
    sourceId: 'trig-1',
    status: 'pending',
    compactAt: T0,
    deadlineAt: after(4 * 60_000 + 15_000),
    expiresAt: after(5 * 60_000),
    nextScheduledRunAt: after(60 * 60_000),
    contextTokens: 150_000,
    ttlMs: 5 * 60_000,
    createdAt: T0,
    updatedAt: T0,
    expireAt: after(30 * 24 * 60 * 60_000),
    ...overrides,
  }
}

function makeConversation(overrides: Partial<AgentConversation> = {}): AgentConversation {
  return {
    sessionId: 'sess-1',
    userId: 'user-1',
    teamId: 'team-1',
    title: 'Recurring Bot',
    firstMessage: 'hello',
    messageCount: 10,
    agentRuntime: 'claude-code',
    activitySeq: 5,
    metadata: { locale: 'pt-BR' },
    createdAt: T0,
    lastActiveAt: T0,
    ...overrides,
  } as AgentConversation
}

describe('processDueIdleCompactions edge cases', () => {
  test('does not start threshold compaction when a person queues a message after the worker claims the conversation', async () => {
    const intent = makeIntent({
      source: 'context_threshold',
      threshold: {
        model: 'example',
        epoch: 'epoch',
        revision: 1,
        replyId: 'reply',
        limit: 1_000_000,
      },
    })
    let reads = 0
    let ran = false
    let released = false

    const result = await processDueIdleCompactions(after(1_000), {
      maxPerSweep: 1,
      getConversation: async () => makeConversation(),
      expireStale: async () => 0,
      claimNext: async () => intent,
      finish: async (_id, _worker, status) => {
        intent.status = status

        return true
      },
      hasActiveRun: async () => false,
      hasQueuedMessage: async () => ++reads >= 2,
      claimSession: async () => () => {
        released = true
      },
      loadPriorMessages: async () => [{ id: 'reply', role: 'assistant', parts: [] }],
      thresholdSession: async () => ({
        sessionId: 'native',
        epoch: 'epoch',
        revision: 1,
        usage: { model: 'example', usedTokens: intent.contextTokens, limitTokens: 1_000_000 },
      }),
      runCompact: async () => {
        ran = true

        return { status: 'completed' }
      },
    })

    expect(result.skipped).toBe(1)
    expect(intent.status).toBe('cancelled')
    expect(ran).toBe(false)
    expect(released).toBe(true)
  })

  test('advances clock across sequential intents so a slow first compact never runs the next cold', async () => {
    const first = makeIntent({
      turnId: 'turn-1',
      deadlineAt: after(2 * 60_000),
      expiresAt: after(2 * 60_000 + 45_000),
    })
    const second = makeIntent({
      turnId: 'turn-2',
      deadlineAt: after(2 * 60_000),
      expiresAt: after(2 * 60_000 + 45_000),
    })
    const items = [first, second]
    let nowMs = after(30_000).getTime()
    const dispatched: string[] = []

    const result = await processDueIdleCompactions(undefined, {
      workerId: 'w1',
      clock: () => new Date(nowMs),
      getConversation: async () => makeConversation(),
      expireStale: async () => 0,
      claimNext: async (now, workerId, leaseMs) => {
        const next = items.find(
          (item) =>
            item.status === 'pending' &&
            item.compactAt.getTime() <= now.getTime() &&
            item.deadlineAt.getTime() > now.getTime(),
        )

        if (!next) return null
        next.status = 'running'
        next.workerId = workerId
        next.claimLeaseUntil = new Date(now.getTime() + leaseMs)

        return next
      },
      finish: async (id, workerId, status, details) => {
        const item = items.find((entry) => entry._id.equals(id))

        if (!item || item.workerId !== workerId) return false
        item.status = status
        item.reason = details.reason

        return true
      },
      hasActiveRun: async () => false,
      hasQueuedMessage: async () => false,
      claimSession: async () => () => {},
      loadPriorMessages: async () => [],
      mintToken: () => 'tok',
      runCompact: async (params) => {
        dispatched.push(params.messages.at(-1)?.id ?? '')
        // First compaction takes 2 minutes, pushing the clock past the second intent's deadline.
        nowMs += 2 * 60_000

        return { status: 'completed' }
      },
    })

    expect(dispatched).toEqual(['idle-compact:sess-1:turn-1'])
    expect(result).toEqual({ expired: 0, completed: 1, skipped: 0, failed: 0 })
    expect(first.status).toBe('completed')
    expect(second.status).toBe('pending')
  })

  test('expires intent inside the safety margin (deadlineAt <= now < expiresAt) without running', async () => {
    const insideMargin = makeIntent({
      turnId: 'margin',
      deadlineAt: after(4 * 60_000 + 15_000),
      expiresAt: after(5 * 60_000),
    })
    let ran = false

    const result = await processDueIdleCompactions(after(4 * 60_000 + 30_000), {
      workerId: 'w1',
      getConversation: async () => makeConversation(),
      expireStale: async () => 0,
      claimNext: async () => {
        if (insideMargin.status !== 'pending') return null
        insideMargin.status = 'running'

        return insideMargin
      },
      finish: async (_id, _w, status, details) => {
        insideMargin.status = status
        insideMargin.reason = details.reason

        return true
      },
      hasActiveRun: async () => false,
      hasQueuedMessage: async () => false,
      claimSession: async () => () => {},
      loadPriorMessages: async () => [],
      mintToken: () => 'tok',
      runCompact: async () => {
        ran = true

        return { status: 'completed' }
      },
    })

    expect(ran).toBe(false)
    expect(result).toEqual({ expired: 0, completed: 0, skipped: 1, failed: 0 })
    expect(insideMargin.status).toBe('expired')
  })

  test('cancels intent when conversation activitySeq advanced after scheduling', async () => {
    const stale = makeIntent({ turnId: 'old-turn', expectedActivitySeq: 5 })
    let ran = false

    const result = await processDueIdleCompactions(after(10_000), {
      workerId: 'w1',
      getConversation: async () => makeConversation({ activitySeq: 6 }),
      expireStale: async () => 0,
      claimNext: async () => {
        if (stale.status !== 'pending') return null
        stale.status = 'running'

        return stale
      },
      finish: async (_id, _w, status, details) => {
        stale.status = status
        stale.reason = details.reason

        return true
      },
      hasActiveRun: async () => false,
      hasQueuedMessage: async () => false,
      claimSession: async () => () => {},
      loadPriorMessages: async () => [],
      mintToken: () => 'tok',
      runCompact: async () => {
        ran = true

        return { status: 'completed' }
      },
    })

    expect(ran).toBe(false)
    expect(result).toEqual({ expired: 0, completed: 0, skipped: 1, failed: 0 })
    expect(stale.status).toBe('cancelled')
    expect(stale.reason).toBe('newer_turn_ran')
  })

  test('forwards conversation locale and credentialAccess to runCompact', async () => {
    const intent = makeIntent({ turnId: 'meta-turn' })
    const captured: TriggerRunParams[] = []

    await processDueIdleCompactions(after(10_000), {
      workerId: 'w1',
      getConversation: async () => makeConversation({ metadata: { locale: 'pt-BR' } }),
      expireStale: async () => 0,
      claimNext: async () => {
        if (intent.status !== 'pending') return null
        intent.status = 'running'

        return intent
      },
      finish: async (_id, _w, status) => {
        intent.status = status

        return true
      },
      hasActiveRun: async () => false,
      hasQueuedMessage: async () => false,
      claimSession: async () => () => {},
      loadPriorMessages: async () => [],
      mintToken: () => 'tok',
      runCompact: async (params) => {
        captured.push(params)

        return { status: 'completed' }
      },
    })

    expect(captured).toHaveLength(1)
    expect(captured[0]?.locale).toBe('pt-BR')
  })
})
