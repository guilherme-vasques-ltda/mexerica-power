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
    createdAt: T0,
    lastActiveAt: T0,
    ...overrides,
  } as AgentConversation
}

class InMemoryIntentStore {
  items: IdleCompactionIntent[]

  constructor(initial: IdleCompactionIntent[]) {
    this.items = initial
  }

  expireStale = async (now: Date): Promise<number> => {
    let count = 0

    for (const item of this.items) {
      if (
        item.status === 'pending' &&
        (item.deadlineAt.getTime() <= now.getTime() || item.expiresAt.getTime() <= now.getTime())
      ) {
        item.status = 'expired'
        item.reason = 'cache_expired_before_run'
        count += 1
      }
    }

    return count
  }

  claimNext = async (
    now: Date,
    workerId: string,
    leaseMs: number,
  ): Promise<IdleCompactionIntent | null> => {
    const candidate = this.items
      .filter(
        (item) =>
          item.status === 'pending' &&
          item.compactAt.getTime() <= now.getTime() &&
          item.deadlineAt.getTime() > now.getTime() &&
          item.expiresAt.getTime() > now.getTime(),
      )
      .sort((a, b) => a.compactAt.getTime() - b.compactAt.getTime())[0]

    if (!candidate) return null
    candidate.status = 'running'
    candidate.workerId = workerId
    candidate.claimedAt = now
    candidate.claimLeaseUntil = new Date(now.getTime() + leaseMs)

    return candidate
  }

  finish = async (
    id: ObjectId,
    workerId: string,
    status: 'completed' | 'skipped' | 'cancelled' | 'failed' | 'expired',
    details: { reason?: string; error?: string },
  ): Promise<boolean> => {
    const item = this.items.find((entry) => entry._id.equals(id))

    if (!item || item.status !== 'running' || item.workerId !== workerId) return false
    item.status = status
    if (details.reason !== undefined) item.reason = details.reason
    if (details.error !== undefined) item.error = details.error

    return true
  }
}

describe('processDueIdleCompactions', () => {
  test('recovers warm pending intent and expires cold one without running cold', async () => {
    const warm = makeIntent({
      turnId: 'warm',
      deadlineAt: after(2 * 60_000 + 15_000),
      expiresAt: after(3 * 60_000),
    })
    const cold = makeIntent({
      turnId: 'cold',
      deadlineAt: after(15_000),
      expiresAt: after(30_000),
    })
    const store = new InMemoryIntentStore([warm, cold])
    const runs: TriggerRunParams[] = []

    const result = await processDueIdleCompactions(after(60_000), {
      workerId: 'w1',
      getConversation: async () => makeConversation(),
      expireStale: store.expireStale,
      claimNext: store.claimNext,
      finish: store.finish,
      hasActiveRun: async () => false,
      hasQueuedMessage: async () => false,
      claimSession: async () => () => {},
      loadPriorMessages: async () => [],
      mintToken: () => 'tok',
      runCompact: async (params) => {
        runs.push(params)

        return { status: 'completed', finishReason: 'stop' }
      },
    })

    expect(result).toEqual({ expired: 1, completed: 1, skipped: 0, failed: 0 })
    expect(cold.status).toBe('expired')
    expect(warm.status).toBe('completed')
    expect(runs).toHaveLength(1)
    expect(runs[0]?.messages.at(-1)?.parts[0]).toEqual({ type: 'text', text: '/compact' })
    expect(runs[0]?.messages.at(-1)?.id).toBe('idle-compact:sess-1:warm')
  })

  test('two concurrent workers only execute the same intent once', async () => {
    const intent = makeIntent()
    const store = new InMemoryIntentStore([intent])
    let runCount = 0
    const deps = {
      getConversation: async () => makeConversation(),
      expireStale: store.expireStale,
      claimNext: store.claimNext,
      finish: store.finish,
      hasActiveRun: async () => false,
      hasQueuedMessage: async () => false,
      claimSession: async () => () => {},
      loadPriorMessages: async () => [],
      mintToken: () => 'tok',
      runCompact: async () => {
        runCount += 1

        return { status: 'completed' as const }
      },
    }

    const [a, b] = await Promise.all([
      processDueIdleCompactions(after(1_000), { ...deps, workerId: 'w1' }),
      processDueIdleCompactions(after(1_000), { ...deps, workerId: 'w2' }),
    ])

    expect(runCount).toBe(1)
    expect(a.completed + b.completed).toBe(1)
    expect(intent.status).toBe('completed')
  })

  test('cancels intent when session is busy or has queued messages', async () => {
    const busy = makeIntent({ turnId: 'busy' })
    const store = new InMemoryIntentStore([busy])
    let runCount = 0

    const result = await processDueIdleCompactions(after(1_000), {
      workerId: 'w1',
      getConversation: async () => makeConversation(),
      expireStale: store.expireStale,
      claimNext: store.claimNext,
      finish: store.finish,
      hasActiveRun: async () => true,
      hasQueuedMessage: async () => false,
      claimSession: async () => () => {},
      loadPriorMessages: async () => [],
      mintToken: () => 'tok',
      runCompact: async () => {
        runCount += 1

        return { status: 'completed' }
      },
    })

    expect(runCount).toBe(0)
    expect(result).toEqual({ expired: 0, completed: 0, skipped: 1, failed: 0 })
    expect(busy.status).toBe('cancelled')
    expect(busy.reason).toBe('session_busy')
  })

  test('marks failed without throwing or retrying infinitely when runner errors', async () => {
    const intent = makeIntent({ turnId: 'boom' })
    const store = new InMemoryIntentStore([intent])
    let released = false

    const result = await processDueIdleCompactions(after(1_000), {
      workerId: 'w1',
      getConversation: async () => makeConversation(),
      expireStale: store.expireStale,
      claimNext: store.claimNext,
      finish: store.finish,
      hasActiveRun: async () => false,
      hasQueuedMessage: async () => false,
      claimSession: async () => () => {
        released = true
      },
      loadPriorMessages: async () => [],
      mintToken: () => 'tok',
      runCompact: async () => {
        throw new Error('runtime exploded')
      },
    })

    expect(released).toBe(true)
    expect(result).toEqual({ expired: 0, completed: 0, skipped: 0, failed: 1 })
    expect(intent.status).toBe('failed')
    expect(intent.error).toContain('runtime exploded')

    const second = await processDueIdleCompactions(after(2_000), {
      workerId: 'w2',
      getConversation: async () => makeConversation(),
      expireStale: store.expireStale,
      claimNext: store.claimNext,
      finish: store.finish,
      hasActiveRun: async () => false,
      hasQueuedMessage: async () => false,
      claimSession: async () => () => {},
      loadPriorMessages: async () => [],
      mintToken: () => 'tok',
      runCompact: async () => {
        throw new Error('should not run again')
      },
    })

    expect(second).toEqual({ expired: 0, completed: 0, skipped: 0, failed: 0 })
  })
})
