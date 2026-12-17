import { beforeEach, describe, expect, test } from 'bun:test'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useDb } from '@/lib/test/doubles/db'
import { useSlackApi } from '@/lib/test/doubles/slack-api'
import { useSlackInstallations } from '@/lib/test/doubles/slack-installations'

import type { SlackDecisionReconcileJob } from './slack-decision-retry'
import type { AgentConversation } from '@/lib/agent/db'

type LockRow = { _id: string; owner: string; until: Date }

const lockStore = new Map<string, LockRow>()
const retryStore = new Map<string, SlackDecisionReconcileJob>()
const createdIndexes: { keys: Record<string, 1 | -1>; options?: Record<string, unknown> }[] = []
const retryCreatedIndexes: { keys: Record<string, 1 | -1>; options?: Record<string, unknown> }[] =
  []
const sharedDbHandle = { id: 'shared-mongo-db' }
let failNextLockRenew = false

const duplicateKeyError = () =>
  Object.assign(new Error('E11000 duplicate key error'), { code: 11000 })

const lockCollectionDouble = {
  db: sharedDbHandle,
  createIndex: (keys: Record<string, 1 | -1>, options?: Record<string, unknown>) => {
    createdIndexes.push({ keys, options })

    return Promise.resolve('until_1')
  },
  updateOne: (
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
    options?: Record<string, unknown>,
  ) => {
    const id = filter._id as string
    const existing = lockStore.get(id)
    const set = update.$set as { owner?: string; until: Date }
    const orClauses = filter.$or as { until?: { $lte?: Date }; owner?: string }[] | undefined

    if (orClauses) {
      const nowLte = orClauses.find((c) => c.until !== undefined)?.until?.$lte
      const wantOwner = orClauses.find((c) => c.owner !== undefined)?.owner
      const matchesExisting =
        existing !== undefined &&
        ((nowLte !== undefined && existing.until.getTime() <= nowLte.getTime()) ||
          existing.owner === wantOwner)

      if (existing && !matchesExisting) {
        if (options?.upsert) return Promise.reject(duplicateKeyError())

        return Promise.resolve({ matchedCount: 0 })
      }
      lockStore.set(id, {
        _id: id,
        owner: set.owner ?? existing?.owner ?? '',
        until: set.until,
      })

      return Promise.resolve({ matchedCount: existing ? 1 : 0, upsertedCount: existing ? 0 : 1 })
    }

    const wantOwner = filter.owner as string | undefined
    const wantGt = (filter.until as { $gt?: Date } | undefined)?.$gt

    if (failNextLockRenew) {
      failNextLockRenew = false

      return Promise.reject(new Error('mongo renew connection dropped'))
    }
    if (
      existing &&
      (!wantOwner || existing.owner === wantOwner) &&
      (!wantGt || existing.until.getTime() > wantGt.getTime())
    ) {
      lockStore.set(id, { _id: id, owner: existing.owner, until: set.until })

      return Promise.resolve({ matchedCount: 1 })
    }

    return Promise.resolve({ matchedCount: 0 })
  },
  deleteOne: (filter: Record<string, unknown>) => {
    const id = filter._id as string
    const wantOwner = filter.owner as string | undefined
    const existing = lockStore.get(id)

    if (existing && (!wantOwner || existing.owner === wantOwner)) {
      lockStore.delete(id)

      return Promise.resolve({ deletedCount: 1 })
    }

    return Promise.resolve({ deletedCount: 0 })
  },
}

const retryCollectionDouble = {
  db: sharedDbHandle,
  createIndex: (keys: Record<string, 1 | -1>, options?: Record<string, unknown>) => {
    retryCreatedIndexes.push({ keys, options })

    return Promise.resolve('idx')
  },
  updateOne: (filter: Record<string, unknown>, update: Record<string, unknown>) => {
    const id = filter._id as string
    const existing = retryStore.get(id)
    const set = (update.$set ?? {}) as Partial<SlackDecisionReconcileJob>
    const setOnInsert = (update.$setOnInsert ?? {}) as Partial<SlackDecisionReconcileJob>
    const next = {
      ...(existing ?? { _id: id, ...setOnInsert }),
      ...set,
    } as SlackDecisionReconcileJob

    retryStore.set(id, next)

    return Promise.resolve({ matchedCount: existing ? 1 : 0, upsertedCount: existing ? 0 : 1 })
  },
  deleteOne: (filter: Record<string, unknown>) => {
    const deleted = retryStore.delete(filter._id as string)

    return Promise.resolve({ deletedCount: deleted ? 1 : 0 })
  },
  find: (filter: Record<string, unknown>) => {
    const lte = (filter.nextAttemptAt as { $lte?: Date } | undefined)?.$lte
    const items = [...retryStore.values()]
      .filter((job) => !lte || job.nextAttemptAt.getTime() <= lte.getTime())
      .sort((a, b) => a.nextAttemptAt.getTime() - b.nextAttemptAt.getTime())

    return { toArray: () => Promise.resolve(items.map((job) => structuredClone(job))) }
  },
}

const slackMessagesSent: { text: string; blocks?: unknown[] }[] = []
let sharedConversation: AgentConversation | null = null
let onSlackUpdate: (() => Promise<void>) | null = null
let onGetConversation: (() => Promise<void>) | null = null

useDb({
  db: () => ({
    collection: (name: string) => {
      if (name === 'mexerica_slack_decision_card_locks') return lockCollectionDouble
      if (name === 'mexerica_slack_decision_reconcile_jobs') return retryCollectionDouble

      return {}
    },
  }),
})
useAgentDb({
  getConversationBySessionId: async () => {
    await onGetConversation?.()

    return sharedConversation ? structuredClone(sharedConversation) : null
  },
})
useSlackInstallations({
  resolveSlackBotForWorkspace: () =>
    Promise.resolve({
      botToken: 'xoxb-test',
      botUserId: 'UBOT',
      nuphosTeamId: 'team-1',
      binding: null,
    }),
})
useSlackApi({
  updateSlackMessage: async (args) => {
    await onSlackUpdate?.()
    slackMessagesSent.push({ text: args.text, blocks: args.blocks })

    return { ok: true }
  },
})

const { withDistributedSlackCardLock } = await import('./slack-decision-lock')
const { reconcileSlackDecisionCards } = await import('./slack-decision-reconcile')
const { refreshSingleSlackDecisionCard } = await import('./slack-decision-refresh')
const { processDueSlackDecisionReconcileRetries } = await import('./slack-decision-retry')

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
  })

beforeEach(() => {
  lockStore.clear()
  retryStore.clear()
  slackMessagesSent.length = 0
  sharedConversation = null
  onSlackUpdate = null
  onGetConversation = null
  failNextLockRenew = false
})

describe('distributed Slack decision card lock across replicas', () => {
  test('installs TTL index once, enforces mutual exclusion, renews active leases, and fails closed on timeout', async () => {
    const events: string[] = []
    let releaseA: (() => void) | undefined
    const gateA = new Promise<void>((resolve) => {
      releaseA = resolve
    })

    const replicaA = withDistributedSlackCardLock(
      'T1:C1:1700.1',
      async () => {
        events.push('A:enter')
        await gateA
        events.push('A:exit')
      },
      { owner: 'replica-A', leaseMs: 120, renewIntervalMs: 30, waitBudgetMs: 1_000 },
    )

    await sleep(20)
    const initialUntil = lockStore.get('T1:C1:1700.1')?.until.getTime() ?? 0
    const replicaB = withDistributedSlackCardLock(
      'T1:C1:1700.1',
      async () => {
        events.push('B:enter')
        await Promise.resolve()
        events.push('B:exit')
      },
      { owner: 'replica-B', leaseMs: 500, renewIntervalMs: 200, waitBudgetMs: 1_000 },
    )

    await sleep(60)
    const renewedUntil = lockStore.get('T1:C1:1700.1')?.until.getTime() ?? 0

    expect(renewedUntil).toBeGreaterThan(initialUntil)
    expect(events).toEqual(['A:enter'])

    await expect(
      withDistributedSlackCardLock(
        'T1:C1:1700.1',
        () => {
          events.push('C:should-never-run')

          return Promise.resolve()
        },
        { owner: 'replica-C', leaseMs: 500, waitBudgetMs: 40 },
      ),
    ).rejects.toThrow('Timed out waiting for Slack decision card lock')

    releaseA?.()
    await Promise.all([replicaA, replicaB])

    expect(events).toEqual(['A:enter', 'A:exit', 'B:enter', 'B:exit'])
    expect(lockStore.size).toBe(0)
    expect(createdIndexes).toEqual([{ keys: { until: 1 }, options: { expireAfterSeconds: 0 } }])
  })

  test('owner-guarded release never deletes another replica lock after lease expiry takeover', async () => {
    let releaseA: (() => void) | undefined
    const gateA = new Promise<void>((resolve) => {
      releaseA = resolve
    })
    let releaseB: (() => void) | undefined
    const gateB = new Promise<void>((resolve) => {
      releaseB = resolve
    })

    const replicaA = withDistributedSlackCardLock(
      'T1:C1:1700.2',
      async () => {
        await gateA
      },
      { owner: 'replica-A', leaseMs: 30, renewIntervalMs: 10_000, waitBudgetMs: 500 },
    )

    await sleep(45)
    let bAcquired = false
    const replicaB = withDistributedSlackCardLock(
      'T1:C1:1700.2',
      async () => {
        bAcquired = true
        await gateB
      },
      { owner: 'replica-B', leaseMs: 5_000, renewIntervalMs: 2_000, waitBudgetMs: 500 },
    )

    await sleep(20)
    expect(bAcquired).toBe(true)
    expect(lockStore.get('T1:C1:1700.2')?.owner).toBe('replica-B')

    // Replica A wakes up and releases late; Replica B's lock must stay intact.
    releaseA?.()
    await replicaA
    expect(lockStore.get('T1:C1:1700.2')?.owner).toBe('replica-B')

    releaseB?.()
    await replicaB
    expect(lockStore.size).toBe(0)
  })

  test('two independent replicas without shared in-memory Maps never let delayed refresh overwrite Dismissed in Mexerica', async () => {
    const cardKey = 'T1:C1:1700.race'
    const slackTimeline: string[] = []
    const dbState: { status: 'open' | 'dismissed' } = { status: 'open' }

    // Ordering 1: Replica A enters lock first and has a slow chat.update("Decision needed");
    // Replica B dismisses in DB and tries to send "Dismissed in Mexerica" concurrently.
    let finishReplicaASlackHttp: (() => void) | undefined
    const replicaASlackHttp = new Promise<void>((resolve) => {
      finishReplicaASlackHttp = resolve
    })

    const replicaARefreshFirst = withDistributedSlackCardLock(
      cardKey,
      async () => {
        if (dbState.status !== 'open') return
        await replicaASlackHttp
        slackTimeline.push('Decision needed')
      },
      { owner: 'replica-A-1', leaseMs: 5_000, renewIntervalMs: 2_000, waitBudgetMs: 2_000 },
    )

    await sleep(15)
    dbState.status = 'dismissed'
    const replicaBDismiss = withDistributedSlackCardLock(
      cardKey,
      async () => {
        await Promise.resolve()
        slackTimeline.push('Dismissed in Mexerica')
      },
      { owner: 'replica-B-1', leaseMs: 5_000, renewIntervalMs: 2_000, waitBudgetMs: 2_000 },
    )

    await sleep(30)
    expect(slackTimeline).toEqual([])
    finishReplicaASlackHttp?.()
    await Promise.all([replicaARefreshFirst, replicaBDismiss])
    expect(slackTimeline).toEqual(['Decision needed', 'Dismissed in Mexerica'])
    expect(slackTimeline.at(-1)).toBe('Dismissed in Mexerica')

    // Ordering 2: Replica B dismisses and acquires lock first; delayed Replica A refresh
    // waits for the lock, re-reads persisted state inside the lock, and skips posting Decision needed.
    slackTimeline.length = 0
    dbState.status = 'open'
    const replicaBDismissFirst = withDistributedSlackCardLock(
      cardKey,
      async () => {
        dbState.status = 'dismissed'
        await sleep(30)
        slackTimeline.push('Dismissed in Mexerica')
      },
      { owner: 'replica-B-2', leaseMs: 5_000, renewIntervalMs: 2_000, waitBudgetMs: 2_000 },
    )

    await sleep(10)
    const replicaADelayedRefresh = withDistributedSlackCardLock(
      cardKey,
      async () => {
        await Promise.resolve()
        // Re-read persisted state inside the distributed lock before calling Slack.
        if (dbState.status !== 'open') return
        slackTimeline.push('Decision needed')
      },
      { owner: 'replica-A-2', leaseMs: 5_000, renewIntervalMs: 2_000, waitBudgetMs: 2_000 },
    )

    await Promise.all([replicaBDismissFirst, replicaADelayedRefresh])
    expect(slackTimeline).toEqual(['Dismissed in Mexerica'])
  })

  test('production refreshSingleSlackDecisionCard blocks on MongoDB lock and re-reads DB so closed card never reverts to Decision needed', async () => {
    const ref = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.prod-race',
      threadTs: '1700.0',
      teamId: 'team-1',
    }
    const cardKey = `${ref.workspaceId}:${ref.channel}:${ref.ts}`

    sharedConversation = {
      sessionId: 'sess-race',
      userId: 'owner-1',
      teamId: 'team-1',
      inputRequests: [
        {
          id: 'req-race',
          category: 'approval',
          question: 'Deploy release?',
          options: ['Approve', 'Cancel'],
          askedAt: new Date(),
          status: 'open',
          revision: 0,
          slackMessages: [ref],
        },
      ],
      closedInputRequests: [],
    } as unknown as AgentConversation

    // Remote Replica B acquires the MongoDB lock directly (no shared in-memory cardQueues),
    // closes req-race in MongoDB, and sends Dismissed in Mexerica.
    const remoteReplicaBDismiss = withDistributedSlackCardLock(
      cardKey,
      async () => {
        sharedConversation = {
          ...sharedConversation!,
          inputRequests: [],
          closedInputRequests: [
            {
              id: 'req-race',
              question: 'Deploy release?',
              outcome: 'answered',
              resolution: { source: 'mexerica', kind: 'dismissed' },
              slackMessages: [ref],
            },
          ],
        } as unknown as AgentConversation
        await sleep(35)
        slackMessagesSent.push({ text: 'Dismissed in Mexerica' })
      },
      { owner: 'remote-replica-B', leaseMs: 5_000, renewIntervalMs: 2_000, waitBudgetMs: 2_000 },
    )

    await sleep(10)
    // Replica A's production refreshSingleSlackDecisionCard waits on the distributed MongoDB lock,
    // then re-reads sharedConversation inside the lock and aborts without sending Decision needed.
    const replicaARefresh = refreshSingleSlackDecisionCard({
      sessionId: 'sess-race',
      requestId: 'req-race',
      teamId: 'team-1',
      ref,
    })

    await Promise.all([remoteReplicaBDismiss, replicaARefresh])
    expect(slackMessagesSent.map((m) => m.text)).toEqual(['Dismissed in Mexerica'])
  })

  test('losing lease renewal (matchedCount === 0 or error) aborts callback before chat.update and schedules durable reconciliation', async () => {
    // 1) Renewal failure immediately marks lease lost and aborts signal.
    failNextLockRenew = true
    let abortedOnRenewError = false

    await withDistributedSlackCardLock(
      'T1:C1:1700.renew-err',
      async (lease) => {
        await sleep(35)
        abortedOnRenewError = lease.signal.aborted && lease.isLost()
        expect(await lease.verifyLease()).toBe(false)
      },
      { owner: 'replica-renew-err', leaseMs: 500, renewIntervalMs: 15, waitBudgetMs: 500 },
    )
    expect(abortedOnRenewError).toBe(true)

    // 2) Refresh loses lease to another replica before chat.update -> 0 buttons sent + durable retry enqueued.
    const ref = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.lease-lost',
      threadTs: '1700.0',
      teamId: 'team-1',
    }
    const cardKey = `${ref.workspaceId}:${ref.channel}:${ref.ts}`

    sharedConversation = {
      sessionId: 'sess-lost',
      userId: 'owner-1',
      teamId: 'team-1',
      inputRequests: [
        {
          id: 'req-lost',
          category: 'approval',
          question: 'Delete prod?',
          options: ['Approve', 'Cancel'],
          askedAt: new Date(),
          status: 'open',
          revision: 0,
          slackMessages: [ref],
        },
      ],
      closedInputRequests: [],
    } as unknown as AgentConversation

    onGetConversation = () => {
      // Another replica took ownership while Replica A was reading MongoDB.
      lockStore.set(cardKey, {
        _id: cardKey,
        owner: 'remote-winner',
        until: new Date(Date.now() + 10_000),
      })

      return Promise.resolve()
    }

    await refreshSingleSlackDecisionCard({
      sessionId: 'sess-lost',
      requestId: 'req-lost',
      teamId: 'team-1',
      ref,
      lockOptions: { owner: 'replica-stale', leaseMs: 1_000, renewIntervalMs: 500 },
    })

    // Zero Slack button updates were sent after lease ownership was lost.
    expect(slackMessagesSent).toEqual([])
    expect(retryStore.size).toBe(1)
    expect(lockStore.get(cardKey)?.owner).toBe('remote-winner')
  })

  test('slack_card_lock_timeout during terminal reconciliation enqueues idempotent retry that settles Dismissed in Mexerica after lock release', async () => {
    const ref = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.timeout-retry',
      threadTs: '1700.0',
      teamId: 'team-1',
    }
    const cardKey = `${ref.workspaceId}:${ref.channel}:${ref.ts}`

    sharedConversation = {
      sessionId: 'sess-retry',
      userId: 'owner-1',
      teamId: 'team-1',
      inputRequests: [],
      closedInputRequests: [
        {
          id: 'req-retry',
          question: 'Deploy release?',
          outcome: 'answered',
          resolution: { source: 'mexerica', kind: 'dismissed' },
          slackMessages: [ref],
        },
      ],
    } as unknown as AgentConversation

    // Replica A holds the lock longer than reconcile's wait budget.
    lockStore.set(cardKey, {
      _id: cardKey,
      owner: 'slow-refresh-replica',
      until: new Date(Date.now() + 10_000),
    })

    await reconcileSlackDecisionCards(
      {
        id: 'req-retry',
        sessionId: 'sess-retry',
        teamId: 'team-1',
        question: 'Deploy release?',
        slackMessages: [ref],
      },
      { source: 'mexerica', kind: 'dismissed' },
      { owner: 'dismiss-replica', waitBudgetMs: 25 },
    )
    // Duplicate timeout enqueues idempotently on the same job key.
    await reconcileSlackDecisionCards(
      {
        id: 'req-retry',
        sessionId: 'sess-retry',
        teamId: 'team-1',
        question: 'Deploy release?',
        slackMessages: [ref],
      },
      { source: 'mexerica', kind: 'dismissed' },
      { owner: 'dismiss-replica-2', waitBudgetMs: 25 },
    )

    expect(slackMessagesSent).toEqual([])
    expect(retryStore.size).toBe(1)
    expect(retryCreatedIndexes.some((idx) => idx.keys.expiresAt === 1)).toBe(true)

    // Once the slow refresh finishes and releases the lock, the durable retry settles the card.
    lockStore.delete(cardKey)
    const settled = await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 5_000))

    expect(settled).toBe(1)
    expect(retryStore.size).toBe(0)
    expect(slackMessagesSent).toHaveLength(1)
    expect(slackMessagesSent[0]?.text).toBe('Dismissed in Mexerica')
    expect(JSON.stringify(slackMessagesSent[0]?.blocks)).not.toContain('"actions"')
  })
})
