import { beforeEach, describe, expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useDb } from '@/lib/test/doubles/db'
import { useSlackAgentBot } from '@/lib/test/doubles/slack-agent-bot'
import { useSlackApi } from '@/lib/test/doubles/slack-api'
import { useSlackInstallations } from '@/lib/test/doubles/slack-installations'

import type { SlackDecisionReconcileJob } from './slack-decision-retry'
import type { AgentConversation } from '@/lib/agent/db'
import type { SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'

type LockRow = { _id: string; owner: string; until: Date }

const lockStore = new Map<string, LockRow>()
const retryStore = new Map<string, SlackDecisionReconcileJob>()
const createdIndexes: { keys: Record<string, 1 | -1>; options?: Record<string, unknown> }[] = []
const retryCreatedIndexes: { keys: Record<string, 1 | -1>; options?: Record<string, unknown> }[] =
  []
const sharedDbHandle = { id: 'shared-mongo-db' }
let failNextLockRenew = false
let onLockRenew: (() => Promise<void>) | null = null

function matchesOptionalField(actual: unknown, cond: unknown): boolean {
  if (typeof cond === 'object' && cond !== null && '$exists' in cond) {
    return (actual !== undefined) === (cond as { $exists: boolean }).$exists
  }

  return actual === cond
}

function matchesRetryFilter(
  job: SlackDecisionReconcileJob,
  filter: Record<string, unknown>,
): boolean {
  if (filter._id !== undefined && job._id !== filter._id) return false
  if ('enqueueToken' in filter && !matchesOptionalField(job.enqueueToken, filter.enqueueToken)) {
    return false
  }
  if (
    'publishLookupCursor' in filter &&
    !matchesOptionalField(job.publishLookupCursor, filter.publishLookupCursor)
  ) {
    return false
  }
  if (
    'cursorResetCount' in filter &&
    !matchesOptionalField(job.cursorResetCount, filter.cursorResetCount)
  ) {
    return false
  }
  if (typeof filter.attempts === 'number' && job.attempts !== filter.attempts) return false
  if (
    filter.nextAttemptAt instanceof Date &&
    job.nextAttemptAt.getTime() !== filter.nextAttemptAt.getTime()
  ) {
    return false
  }
  if (typeof filter.ownerUserId === 'string' && job.ownerUserId !== filter.ownerUserId) return false
  if (typeof filter.sessionId === 'string' && job.sessionId !== filter.sessionId) return false
  if (
    typeof filter.sessionId === 'object' &&
    filter.sessionId !== null &&
    '$in' in filter.sessionId
  ) {
    const allowed = (filter.sessionId as { $in: unknown[] }).$in
    const matchesEmpty =
      allowed.includes(job.sessionId) || (!job.sessionId && allowed.includes(null))

    if (!matchesEmpty) return false
  }
  const orClauses = filter.$or as Record<string, unknown>[] | undefined

  if (orClauses) {
    const anyMatch = orClauses.some((clause) => {
      if (clause.teamId instanceof RegExp) {
        return typeof job.teamId === 'string' && clause.teamId.test(job.teamId)
      }
      if (clause['ref.teamId'] instanceof RegExp) {
        return typeof job.ref.teamId === 'string' && clause['ref.teamId'].test(job.ref.teamId)
      }

      return false
    })

    if (!anyMatch) return false
  }

  return true
}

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
      if (lockAcquireError) return Promise.reject(lockAcquireError)
      const targetedErr = lockAcquireErrorForId?.(id)

      if (targetedErr) return Promise.reject(targetedErr)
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
    const renewHook = onLockRenew

    if (renewHook) {
      onLockRenew = null

      return renewHook().then(() => {
        const latest = lockStore.get(id)

        if (
          latest &&
          (!wantOwner || latest.owner === wantOwner) &&
          (!wantGt || latest.until.getTime() > wantGt.getTime())
        ) {
          lockStore.set(id, { _id: id, owner: latest.owner, until: set.until })

          return { matchedCount: 1 }
        }

        return { matchedCount: 0 }
      })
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
  findOne: (filter: Record<string, unknown>) => {
    const id = filter._id as string | undefined
    const candidates =
      id !== undefined
        ? [retryStore.get(id)].filter((j): j is SlackDecisionReconcileJob => j !== undefined)
        : [...retryStore.values()]
    const hit = candidates.find((job) => matchesRetryFilter(job, filter))

    return Promise.resolve(hit ? structuredClone(hit) : null)
  },
  updateOne: (
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
    options?: { upsert?: boolean },
  ) => {
    const injectedErr = retryUpdateError?.(filter, update, options)

    if (injectedErr) return Promise.reject(injectedErr)
    const id = filter._id as string
    const existing = retryStore.get(id)

    if (existing && !matchesRetryFilter(existing, filter)) {
      return Promise.resolve({ matchedCount: 0, upsertedCount: 0 })
    }
    if (!existing && !options?.upsert) {
      return Promise.resolve({ matchedCount: 0, upsertedCount: 0 })
    }
    const set = (update.$set ?? {}) as Partial<SlackDecisionReconcileJob>
    const setOnInsert = (update.$setOnInsert ?? {}) as Partial<SlackDecisionReconcileJob>
    const unsetRaw = update.$unset
    const unsetKeys = new Set(unsetRaw && typeof unsetRaw === 'object' ? Object.keys(unsetRaw) : [])
    const merged = {
      ...(existing ?? { _id: id, ...setOnInsert }),
      ...set,
    } as Record<string, unknown>
    const next = Object.fromEntries(Object.entries(merged).filter(([k]) => !unsetKeys.has(k)))

    retryStore.set(id, next as unknown as SlackDecisionReconcileJob)

    return Promise.resolve({ matchedCount: existing ? 1 : 0, upsertedCount: existing ? 0 : 1 })
  },
  deleteOne: (filter: Record<string, unknown>) => {
    const id = filter._id as string
    const existing = retryStore.get(id)

    if (existing && matchesRetryFilter(existing, filter)) {
      retryStore.delete(id)

      return Promise.resolve({ deletedCount: 1 })
    }

    return Promise.resolve({ deletedCount: 0 })
  },
  deleteMany: (filter: Record<string, unknown>) => {
    let deletedCount = 0

    for (const [id, job] of retryStore.entries()) {
      if (matchesRetryFilter(job, filter)) {
        retryStore.delete(id)
        deletedCount += 1
      }
    }

    return Promise.resolve({ deletedCount })
  },
  find: (filter: Record<string, unknown>) => {
    const lte = (filter.nextAttemptAt as { $lte?: Date } | undefined)?.$lte
    const items = [...retryStore.values()]
      .filter(
        (job) =>
          matchesRetryFilter(job, filter) && (!lte || job.nextAttemptAt.getTime() <= lte.getTime()),
      )
      .sort((a, b) => a.nextAttemptAt.getTime() - b.nextAttemptAt.getTime())

    return { toArray: () => Promise.resolve(items.map((job) => structuredClone(job))) }
  },
}

const slackMessagesSent: { text: string; blocks?: unknown[]; signal?: AbortSignal }[] = []
const slackPostsSent: { blocks?: unknown[]; signal?: AbortSignal }[] = []
const slackThreadReplies: Record<string, unknown>[] = []
const deletedMessageSessions: string[] = []
let sharedConversation: AgentConversation | null = null
let onSlackUpdate: ((args: { signal?: AbortSignal }) => Promise<void>) | null = null
let onGetConversation: (() => Promise<void>) | null = null
let failNextConversationWrite = false
let failNextClosedAttachWrite = false
let lockAcquireError: Error | null = null
let lockAcquireErrorForId: ((id: string) => Error | null) | null = null
let retryUpdateError:
  | ((
      filter: Record<string, unknown>,
      update: Record<string, unknown>,
      options?: { upsert?: boolean },
    ) => Error | null)
  | null = null
let failNextRepliesError: Error | null = null
let onFetchThreadReplies:
  | ((args: {
      cursor?: string
      oldest?: string
      maxMessages?: number
      maxPages?: number
    }) => Promise<{ messages: Record<string, unknown>[]; hasMore: boolean; nextCursor?: string }>)
  | null = null
let onPostSlackMessage:
  ((args: { blocks?: unknown[]; signal?: AbortSignal }) => Promise<void> | void) | null = null
let onAfterMarkPublishPending: (() => Promise<void> | void) | null = null
let onBeforeMessageDelete: (() => Promise<void> | void) | null = null
let nextPostTs = '1700.posted-1'
let onBeforeClosedAttach: (() => void) | null = null
let onAfterClosedAttach: (() => Promise<void> | void) | null = null
let onBeforeOpenAttach: (() => void) | null = null
let onAfterOpenAttach: (() => Promise<void> | void) | null = null
let onConversationFindOne: (() => Promise<void> | void) | null = null
let onWithTransaction: (() => Promise<void> | void) | null = null
let botLookupCount = 0
let activeSlackThread:
  | {
      slackWorkspaceId: string
      slackChannelId: string
      slackThreadTs: string
      teamId?: string
    }
  | null
  | undefined

function applyConversationCloseOrWaiting(
  conv: AgentConversation,
  update: Record<string, unknown>,
): boolean {
  const push = update.$push as
    | {
        closedInputRequests?: { $each?: NonNullable<AgentConversation['closedInputRequests']> }
        waitingAnswers?: unknown
      }
    | undefined
  const pullInputId = (update.$pull as { inputRequests?: { id?: string } } | undefined)
    ?.inputRequests?.id

  if (pullInputId && push?.closedInputRequests?.$each) {
    if (!conv.inputRequests?.some((entry) => entry.id === pullInputId)) return false
    conv.inputRequests = conv.inputRequests.filter((entry) => entry.id !== pullInputId)
    conv.closedInputRequests = [
      ...(conv.closedInputRequests ?? []),
      ...push.closedInputRequests.$each,
    ]

    return true
  }
  if (push?.waitingAnswers) {
    conv.waitingAnswers = [...(conv.waitingAnswers ?? []), push.waitingAnswers as never]

    return true
  }

  return false
}

const agentConversationsDouble = {
  findOne: async (filter: Record<string, unknown>) => {
    if (onConversationFindOne) {
      const hook = onConversationFindOne

      onConversationFindOne = null
      await hook()
    }
    if (
      !sharedConversation ||
      sharedConversation.sessionId !== filter.sessionId ||
      sharedConversation.userId !== filter.userId
    ) {
      return null
    }

    return structuredClone(sharedConversation)
  },
  updateOne: async (filter: Record<string, unknown>, update: Record<string, unknown>) => {
    if (failNextConversationWrite) {
      failNextConversationWrite = false

      throw new Error('MongoNetworkError: write interrupted')
    }
    if (
      !sharedConversation ||
      sharedConversation.sessionId !== filter.sessionId ||
      sharedConversation.userId !== filter.userId
    ) {
      return { matchedCount: 0 }
    }
    const set = update.$set as { 'inputRequests.$.slackPublishPending'?: boolean } | undefined

    if (set && 'inputRequests.$.slackPublishPending' in set) {
      const elemMatch = (
        filter.inputRequests as { $elemMatch?: { id?: string; status?: string } } | undefined
      )?.$elemMatch
      const req = elemMatch
        ? sharedConversation.inputRequests?.find(
            (entry) => entry.id === elemMatch.id && entry.status === elemMatch.status,
          )
        : undefined

      if (req && onAfterMarkPublishPending) {
        const hook = onAfterMarkPublishPending

        onAfterMarkPublishPending = null
        await hook()
      }

      return { matchedCount: req ? 1 : 0 }
    }
    if (applyConversationCloseOrWaiting(sharedConversation, update)) return { matchedCount: 1 }
    const push = update.$push as
      | {
          'inputRequests.$.slackMessages'?: SlackDecisionMessageRef
          inputRequests?: { $each?: NonNullable<AgentConversation['inputRequests']> }
        }
      | undefined
    const elemMatch = (filter.inputRequests as { $elemMatch?: Record<string, unknown> } | undefined)
      ?.$elemMatch

    if (push?.['inputRequests.$.slackMessages'] && elemMatch) {
      if (onBeforeOpenAttach) onBeforeOpenAttach()
      const req = sharedConversation.inputRequests?.find((entry) => {
        if (entry.id !== elemMatch.id || entry.status !== elemMatch.status) return false
        if (typeof elemMatch.revision === 'number') return entry.revision === elemMatch.revision
        if (Array.isArray(elemMatch.$or)) return (entry.revision ?? 0) === 0

        return true
      })

      if (!req) return { matchedCount: 0 }
      req.slackMessages = [...(req.slackMessages ?? []), push['inputRequests.$.slackMessages']]
      if (onAfterOpenAttach) {
        const hook = onAfterOpenAttach

        onAfterOpenAttach = null
        await hook()
      }

      return { matchedCount: 1 }
    }
    if (push?.inputRequests?.$each) {
      const pullId = (update.$pull as { closedInputRequests?: { id?: string } } | undefined)
        ?.closedInputRequests?.id
      const notId = (filter['inputRequests.id'] as { $ne?: string } | undefined)?.$ne

      if (notId && sharedConversation.inputRequests?.some((entry) => entry.id === notId)) {
        return { matchedCount: 0 }
      }
      sharedConversation.inputRequests = [
        ...(sharedConversation.inputRequests ?? []),
        ...push.inputRequests.$each,
      ]
      if (pullId) {
        sharedConversation.closedInputRequests = (
          sharedConversation.closedInputRequests ?? []
        ).filter((entry) => entry.id !== pullId)
      }

      return { matchedCount: 1 }
    }
    const addToSet = update.$addToSet as
      { 'closedInputRequests.$.slackMessages'?: SlackDecisionMessageRef } | undefined
    const closedId = filter['closedInputRequests.id'] as string | undefined

    if (addToSet?.['closedInputRequests.$.slackMessages'] && closedId) {
      if (failNextClosedAttachWrite) {
        failNextClosedAttachWrite = false

        throw new Error('MongoNetworkError: closed attach write interrupted')
      }
      if (onBeforeClosedAttach) {
        const hook = onBeforeClosedAttach

        onBeforeClosedAttach = null
        hook()
      }
      const closed = sharedConversation.closedInputRequests?.find((entry) => entry.id === closedId)

      if (!closed) return { matchedCount: 0 }
      closed.slackMessages = [
        ...(closed.slackMessages ?? []),
        addToSet['closedInputRequests.$.slackMessages'],
      ]
      if (onAfterClosedAttach) {
        const hook = onAfterClosedAttach

        onAfterClosedAttach = null
        await hook()
      }

      return { matchedCount: 1 }
    }

    return { matchedCount: 0 }
  },
  deleteOne: (filter: Record<string, unknown>) => {
    if (sharedConversation && sharedConversation.sessionId === filter.sessionId) {
      sharedConversation = null

      return Promise.resolve({ deletedCount: 1 })
    }

    return Promise.resolve({ deletedCount: 0 })
  },
}

function setSharedConversation(next: AgentConversation | null): void {
  sharedConversation = next
}

useDb({
  withTransaction: async (body) => {
    if (onWithTransaction) {
      const hook = onWithTransaction

      onWithTransaction = null
      await hook()
    }
    const snapshot = sharedConversation ? structuredClone(sharedConversation) : null

    try {
      await body({ id: 'tx-session' } as never)
    } catch (error) {
      setSharedConversation(snapshot)
      throw error
    }
  },
  db: () => ({
    collection: (name: string) => {
      if (name === 'mexerica_slack_decision_card_locks') return lockCollectionDouble
      if (name === 'mexerica_slack_decision_reconcile_jobs') return retryCollectionDouble
      if (name === 'agent_conversations') return agentConversationsDouble
      if (name === 'agent_messages') {
        return {
          deleteMany: async (filter: Record<string, unknown>) => {
            if (onBeforeMessageDelete) {
              const hook = onBeforeMessageDelete

              onBeforeMessageDelete = null
              await hook()
            }
            if (typeof filter.sessionId === 'string') deletedMessageSessions.push(filter.sessionId)

            return { deletedCount: 1 }
          },
        }
      }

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
useSlackAgentBot({
  getSlackAgentThreadBySessionId: (sessionId) => {
    if (activeSlackThread === null) return Promise.resolve(null)

    return Promise.resolve({
      sessionId,
      teamId: activeSlackThread?.teamId ?? sharedConversation?.teamId ?? 'team-1',
      slackWorkspaceId: activeSlackThread?.slackWorkspaceId ?? 'T1',
      slackChannelId: activeSlackThread?.slackChannelId ?? 'C1',
      slackThreadTs: activeSlackThread?.slackThreadTs ?? '1700.0',
      ownerUserId: sharedConversation?.userId ?? 'owner-1',
      createdAt: new Date(),
      updatedAt: new Date(),
    })
  },
})
useSlackInstallations({
  resolveSlackBotForWorkspace: () => {
    botLookupCount += 1

    return Promise.resolve({
      botToken: 'xoxb-test',
      botUserId: 'UBOT',
      nuphosTeamId: 'team-1',
      binding: null,
    })
  },
})
useSlackApi({
  fetchSlackThreadReplies: (args) => {
    if (onFetchThreadReplies) return onFetchThreadReplies(args)
    if (failNextRepliesError) {
      const err = failNextRepliesError

      failNextRepliesError = null

      return Promise.reject(err)
    }

    return Promise.resolve({ messages: [...slackThreadReplies], hasMore: false })
  },
  postSlackMessage: async (args) => {
    slackPostsSent.push({ blocks: args.blocks, signal: args.signal })
    await onPostSlackMessage?.({ blocks: args.blocks, signal: args.signal })

    return { ok: true, ts: nextPostTs }
  },
  updateSlackMessage: async (args) => {
    await onSlackUpdate?.({ signal: args.signal })
    slackMessagesSent.push({ text: args.text, blocks: args.blocks, signal: args.signal })

    return { ok: true }
  },
})

const { closeInputRequestRecord } = await import('@/lib/agent/db/closed-input-requests')
const { reopenInputRequest } = await import('@/lib/agent/db/pending-decision')
const { removeExternalChat } = await import('@/lib/slack/external-chats')
const { concludeChatConnect } = await import('./chat-connect-mcp-select')
const { parseDecisionChoiceValue } = await import('./slack-decision-blocks')
const { publishDecisionToSlack } = await import('./slack-decision-cards')
const { withDistributedSlackCardLock } = await import('./slack-decision-lock')
const { registerSlackDecisionCardHooks } = await import('./slack-decision-wiring')

registerSlackDecisionCardHooks()

const { reconcileSlackDecisionCards, updateVerifiedSlackDecisionMessages } =
  await import('./slack-decision-reconcile')
const { reconcileOrphanedPost, refreshSingleSlackDecisionCard } =
  await import('./slack-decision-refresh')
const {
  enqueueSlackDecisionReconcileRetry,
  processDueSlackDecisionReconcileRetries,
  startSlackDecisionReconcileSweep,
} = await import('./slack-decision-retry')
const { APPROVAL_DATA } = await import('./team-data/approval-data')

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
  })

beforeEach(() => {
  lockStore.clear()
  retryStore.clear()
  slackMessagesSent.length = 0
  slackPostsSent.length = 0
  slackThreadReplies.length = 0
  deletedMessageSessions.length = 0
  sharedConversation = null
  onSlackUpdate = null
  onGetConversation = null
  onLockRenew = null
  failNextLockRenew = false
  failNextConversationWrite = false
  failNextClosedAttachWrite = false
  lockAcquireError = null
  lockAcquireErrorForId = null
  retryUpdateError = null
  failNextRepliesError = null
  onFetchThreadReplies = null
  onPostSlackMessage = null
  onAfterMarkPublishPending = null
  onBeforeMessageDelete = null
  nextPostTs = '1700.posted-1'
  onBeforeClosedAttach = null
  onAfterClosedAttach = null
  onBeforeOpenAttach = null
  onAfterOpenAttach = null
  onConversationFindOne = null
  onWithTransaction = null
  botLookupCount = 0
  activeSlackThread = undefined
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
      ownerUserId: 'owner-1',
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
      ownerUserId: 'owner-1',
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
        ownerUserId: 'owner-1',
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
        ownerUserId: 'owner-1',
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

  test('verifyLease re-evaluates lease loss post-await and propagates lease.signal into updateSlackMessage', async () => {
    let releaseVerifyRpc: (() => void) | undefined
    const verifyRpcGate = new Promise<void>((resolve) => {
      releaseVerifyRpc = resolve
    })
    let signalInVerifyRpc: (() => void) | undefined
    const inVerifyRpc = new Promise<void>((resolve) => {
      signalInVerifyRpc = resolve
    })

    let verifyResult = true
    let abortedBeforeReturn = false

    await withDistributedSlackCardLock(
      'T1:C1:1700.post-await',
      async (lease) => {
        onLockRenew = async () => {
          signalInVerifyRpc?.()
          await verifyRpcGate
        }
        const verifyPromise = lease.verifyLease()

        await inVerifyRpc
        // While verifyLease() awaits MongoDB, a concurrent renewal fails and marks the lease lost.
        failNextLockRenew = true
        await sleep(30)
        abortedBeforeReturn = lease.signal.aborted && lease.isLost()
        releaseVerifyRpc?.()
        verifyResult = await verifyPromise
      },
      { owner: 'replica-post-await', leaseMs: 500, renewIntervalMs: 15, waitBudgetMs: 500 },
    )

    expect(abortedBeforeReturn).toBe(true)
    expect(verifyResult).toBe(false)

    // Verify lease.signal is passed directly into updateSlackMessage.
    const ref = { workspaceId: 'T1', channel: 'C1', ts: '1700.signal-pass', teamId: 'team-1' }

    setSharedConversation({
      sessionId: 'sess-signal',
      userId: 'owner-1',
      teamId: 'team-1',
      inputRequests: [],
      closedInputRequests: [
        {
          id: 'req-signal',
          question: 'Ship?',
          outcome: 'answered',
          resolution: { source: 'mexerica', kind: 'dismissed' },
          slackMessages: [ref],
        },
      ],
    } as unknown as AgentConversation)

    await reconcileSlackDecisionCards(
      {
        id: 'req-signal',
        sessionId: 'sess-signal',
        ownerUserId: 'owner-1',
        teamId: 'team-1',
        question: 'Ship?',
        slackMessages: [ref],
      },
      { source: 'mexerica', kind: 'dismissed' },
    )
    expect(slackMessagesSent).toHaveLength(1)
    expect(slackMessagesSent[0]?.signal).toBeInstanceOf(AbortSignal)
  })

  test('matchedCount === 0 in updateVerifiedSlackDecisionMessages and transport error after lease loss in refresh both enqueue durable outbox with sessionId', async () => {
    const refA = { workspaceId: 'T1', channel: 'C1', ts: '1700.verify-zero', teamId: 'team-1' }
    const cardKeyA = `${refA.workspaceId}:${refA.channel}:${refA.ts}`
    const responseUrlReplies: unknown[] = []

    setSharedConversation({
      sessionId: 'sess-verify-zero',
      userId: 'owner-verify',
      teamId: 'team-1',
      inputRequests: [],
      closedInputRequests: [
        {
          id: 'req-verify-zero',
          question: 'Deploy?',
          outcome: 'answered',
          resolution: {
            source: 'slack',
            kind: 'answered',
            slackUserId: 'U1',
            chosenOption: 'Approve',
          },
          slackMessages: [refA],
        },
      ],
    } as unknown as AgentConversation)

    // Force verifyLease() to return matchedCount: 0 while updateVerifiedSlackDecisionMessages runs.
    onLockRenew = () => {
      lockStore.set(cardKeyA, {
        _id: cardKeyA,
        owner: 'other-replica',
        until: new Date(Date.now() + 10_000),
      })

      return Promise.resolve()
    }
    await updateVerifiedSlackDecisionMessages({
      botToken: 'xoxb-test',
      botNuphosTeamId: 'team-1',
      slackWorkspaceId: 'T1',
      teamId: 'team-1',
      sessionId: 'sess-verify-zero',
      ownerUserId: 'owner-verify',
      clickedTarget: { channel: 'C1', ts: refA.ts },
      recordedRefs: [refA],
      question: 'Deploy?',
      statusText: 'Answered by <@U1>',
      chosenOption: 'Approve',
      fallbackText: 'Answered by <@U1>',
      fallbackResolution: { source: 'slack', kind: 'answered', slackUserId: 'U1' },
      repliers: {
        reply: (payload) => {
          responseUrlReplies.push(payload)

          return Promise.resolve()
        },
        reject: () => Promise.resolve(),
        ephemeral: () => Promise.resolve(),
        setBotToken: () => {
          // noop in test
        },
      },
      requestId: 'req-verify-zero',
      lockOptions: { owner: 'replica-click', leaseMs: 1_000, renewIntervalMs: 500 },
    })

    expect(slackMessagesSent).toEqual([])
    expect(responseUrlReplies).toEqual([])
    expect(retryStore.size).toBe(1)
    const [jobA] = [...retryStore.values()]

    expect(jobA?.sessionId).toBe('sess-verify-zero')
    expect(jobA?.ownerUserId).toBe('owner-verify')

    // Case B: refresh loses lease while updateSlackMessage is in flight and transport throws -> enqueues outbox.
    retryStore.clear()
    const refB = { workspaceId: 'T1', channel: 'C1', ts: '1700.refresh-abort', teamId: 'team-1' }

    sharedConversation = {
      sessionId: 'sess-refresh-abort',
      userId: 'owner-refresh',
      teamId: 'team-1',
      inputRequests: [
        {
          id: 'req-refresh-abort',
          category: 'approval',
          question: 'Run deploy?',
          options: ['Yes', 'No'],
          askedAt: new Date(),
          status: 'open',
          revision: 1,
          slackMessages: [refB],
        },
      ],
      closedInputRequests: [],
    } as unknown as AgentConversation

    onSlackUpdate = async ({ signal }) => {
      // Wait for renewal failure to abort the lease signal while HTTP is in flight, then fail transport.
      failNextLockRenew = true
      await new Promise<void>((resolve) => {
        if (signal?.aborted) resolve()
        else signal?.addEventListener('abort', () => resolve(), { once: true })
      })
      throw new Error('Slack request aborted after lease loss')
    }

    await refreshSingleSlackDecisionCard({
      sessionId: 'sess-refresh-abort',
      ownerUserId: 'owner-refresh',
      requestId: 'req-refresh-abort',
      teamId: 'team-1',
      ref: refB,
      lockOptions: { owner: 'replica-refresh', leaseMs: 500, renewIntervalMs: 15 },
    })

    expect(slackMessagesSent).toEqual([])
    expect(retryStore.size).toBe(1)
    const [jobB] = [...retryStore.values()]

    expect(jobB?.sessionId).toBe('sess-refresh-abort')
    expect(jobB?.ownerUserId).toBe('owner-refresh')
  })

  test('outbox enqueueToken CAS prevents an older sweep from deleting a deleted-and-recreated dismiss job on the same key', async () => {
    const ref = { workspaceId: 'T1', channel: 'C1', ts: '1700.cas-token', teamId: 'team-1' }

    sharedConversation = {
      sessionId: 'sess-cas',
      userId: 'owner-cas',
      teamId: 'team-1',
      inputRequests: [
        {
          id: 'req-cas',
          category: 'approval',
          question: 'Ship build?',
          options: ['Ship', 'Cancel'],
          askedAt: new Date(),
          status: 'open',
          revision: 1,
          slackMessages: [ref],
        },
      ],
      closedInputRequests: [],
    } as unknown as AgentConversation

    await enqueueSlackDecisionReconcileRetry({
      requestId: 'req-cas',
      sessionId: 'sess-cas',
      ownerUserId: 'owner-cas',
      teamId: 'team-1',
      ref,
      delayMs: 0,
    })
    const jobId = `${ref.workspaceId}:${ref.channel}:${ref.ts}:req-cas`
    const firstToken = retryStore.get(jobId)?.enqueueToken

    expect(firstToken).toBeDefined()

    let injectedDeleteAndReinsert = false
    let recreatedToken: string | undefined

    onSlackUpdate = async () => {
      if (injectedDeleteAndReinsert) return
      injectedDeleteAndReinsert = true
      // Simulate another sweep deleting the original job, followed by a fresh dismiss re-inserting
      // on the exact same _id: a monotonic counter would recycle 1, while enqueueToken stays unique.
      retryStore.delete(jobId)
      sharedConversation = {
        sessionId: 'sess-cas',
        userId: 'owner-cas',
        teamId: 'team-1',
        inputRequests: [],
        closedInputRequests: [
          {
            id: 'req-cas',
            question: 'Ship build?',
            outcome: 'answered',
            resolution: { source: 'mexerica', kind: 'dismissed' },
            slackMessages: [ref],
          },
        ],
      } as unknown as AgentConversation
      await enqueueSlackDecisionReconcileRetry({
        requestId: 'req-cas',
        sessionId: 'sess-cas',
        ownerUserId: 'owner-cas',
        teamId: 'team-1',
        ref,
        fallbackResolution: { source: 'mexerica', kind: 'dismissed' },
        delayMs: 0,
      })
      recreatedToken = retryStore.get(jobId)?.enqueueToken
    }

    const firstSettled = await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 1_000))

    // Sweep 1 must NOT delete the recreated job with its distinct enqueueToken.
    expect(recreatedToken).toBeDefined()
    expect(recreatedToken).not.toBe(firstToken)
    expect(firstSettled).toBe(0)
    expect(retryStore.size).toBe(1)
    expect(retryStore.get(jobId)?.enqueueToken).toBe(recreatedToken)

    const secondSettled = await processDueSlackDecisionReconcileRetries(
      new Date(Date.now() + 1_000),
    )

    expect(secondSettled).toBe(1)
    expect(retryStore.size).toBe(0)
    expect(slackMessagesSent.at(-1)?.text).toBe('Dismissed in Mexerica')
    expect(JSON.stringify(slackMessagesSent.at(-1)?.blocks)).not.toContain('"actions"')
  })

  test('outbox supports eraseTeam/eraseAccount, drops deleted sessions without posting, and retries transient DB errors', async () => {
    const entry = APPROVAL_DATA.find(
      (item) => item.collection === 'mexerica_slack_decision_reconcile_jobs',
    )

    expect(entry?.eraseTeam).toBeDefined()
    expect(entry?.eraseAccount).toBeDefined()

    const ref1 = { workspaceId: 'T1', channel: 'C1', ts: '1700.erase-1', teamId: 'team-alpha' }
    const ref2 = { workspaceId: 'T1', channel: 'C1', ts: '1700.erase-2', teamId: 'TEAM-ALPHA' }
    const ref3 = { workspaceId: 'T1', channel: 'C1', ts: '1700.erase-3', teamId: 'team-beta' }

    await enqueueSlackDecisionReconcileRetry({
      requestId: 'req-e1',
      sessionId: 'sess-e1',
      ownerUserId: 'user-1',
      teamId: 'team-alpha',
      ref: ref1,
    })
    await enqueueSlackDecisionReconcileRetry({
      requestId: 'req-e2',
      sessionId: 'sess-e2',
      ownerUserId: 'user-2',
      teamId: 'TEAM-ALPHA',
      ref: ref2,
    })
    await enqueueSlackDecisionReconcileRetry({
      requestId: 'req-e3',
      sessionId: 'sess-e3',
      ownerUserId: 'user-3',
      teamId: 'team-beta',
      ref: ref3,
    })

    await entry!.eraseTeam!('team-alpha')
    expect(retryStore.size).toBe(1)
    expect([...retryStore.values()][0]?.ownerUserId).toBe('user-3')

    await entry!.eraseAccount!('user-3')
    expect(retryStore.size).toBe(0)

    // Deleted session (conversation === null) drops job without sending stored fallback payload to Slack.
    const refDel = { workspaceId: 'T1', channel: 'C1', ts: '1700.deleted-sess', teamId: 'team-1' }

    sharedConversation = null
    await enqueueSlackDecisionReconcileRetry({
      requestId: 'req-del',
      sessionId: 'sess-deleted',
      ownerUserId: 'owner-del',
      teamId: 'team-1',
      question: 'Secret question?',
      ref: refDel,
      fallbackResolution: { source: 'mexerica', kind: 'dismissed' },
      delayMs: 0,
    })
    const dropped = await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 1_000))

    expect(dropped).toBe(1)
    expect(retryStore.size).toBe(0)
    expect(slackMessagesSent).toEqual([])

    // Transient DB read error reschedules job with backoff without dropping payload.
    const refErr = { workspaceId: 'T1', channel: 'C1', ts: '1700.db-err', teamId: 'team-1' }
    const errJobId = `${refErr.workspaceId}:${refErr.channel}:${refErr.ts}:req-db-err`

    await enqueueSlackDecisionReconcileRetry({
      requestId: 'req-db-err',
      sessionId: 'sess-db-err',
      ownerUserId: 'owner-err',
      teamId: 'team-1',
      ref: refErr,
      fallbackResolution: { source: 'mexerica', kind: 'dismissed' },
      delayMs: 0,
    })
    onGetConversation = () => Promise.reject(new Error('MongoNetworkError: ECONNRESET'))
    const errSettled = await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 1_000))

    expect(errSettled).toBe(0)
    expect(retryStore.size).toBe(1)
    expect(retryStore.get(errJobId)?.attempts).toBe(1)
    expect(slackMessagesSent).toEqual([])

    // Once DB recovers, next sweep settles normally.
    onGetConversation = null
    sharedConversation = {
      sessionId: 'sess-db-err',
      userId: 'owner-err',
      teamId: 'team-1',
      inputRequests: [],
      closedInputRequests: [
        {
          id: 'req-db-err',
          question: 'Proceed?',
          outcome: 'answered',
          resolution: { source: 'mexerica', kind: 'dismissed' },
          slackMessages: [refErr],
        },
      ],
    } as unknown as AgentConversation
    const recovered = await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 60_000))

    expect(recovered).toBe(1)
    expect(retryStore.size).toBe(0)
    expect(slackMessagesSent).toHaveLength(1)
    expect(slackMessagesSent[0]?.text).toBe('Dismissed in Mexerica')
  })

  test('startSlackDecisionReconcileSweep stop() awaits an in-flight sweep before resolving', async () => {
    const ref = { workspaceId: 'T1', channel: 'C1', ts: '1700.stop-drain', teamId: 'team-1' }

    sharedConversation = {
      sessionId: 'sess-stop',
      userId: 'owner-stop',
      teamId: 'team-1',
      inputRequests: [],
      closedInputRequests: [
        {
          id: 'req-stop',
          question: 'Finish before shutdown?',
          outcome: 'answered',
          resolution: { source: 'mexerica', kind: 'dismissed' },
          slackMessages: [ref],
        },
      ],
    } as unknown as AgentConversation

    await enqueueSlackDecisionReconcileRetry({
      requestId: 'req-stop',
      sessionId: 'sess-stop',
      ownerUserId: 'owner-stop',
      teamId: 'team-1',
      ref,
      delayMs: 0,
    })

    let markInsideSlack: (() => void) | undefined
    const insideSlack = new Promise<void>((resolve) => {
      markInsideSlack = resolve
    })
    let releaseSlack: (() => void) | undefined
    const slackGate = new Promise<void>((resolve) => {
      releaseSlack = resolve
    })

    onSlackUpdate = async () => {
      markInsideSlack?.()
      await slackGate
    }

    const stop = startSlackDecisionReconcileSweep(5)

    await insideSlack
    let stopResolved = false
    const stopPromise = stop().then(() => {
      stopResolved = true
    })

    // stop() must remain pending while the active sweep is awaiting Slack + MongoDB cleanup.
    await Promise.resolve()
    expect(stopResolved).toBe(false)

    releaseSlack?.()
    await stopPromise
    expect(stopResolved).toBe(true)
    expect(retryStore.size).toBe(0)
    expect(slackMessagesSent).toHaveLength(1)
  })

  test('outbox rejects blank sessionId/ownerUserId and drops legacy jobs without verifiable sessionId without posting', async () => {
    const ref = { workspaceId: 'T1', channel: 'C1', ts: '1700.legacy-drop', teamId: 'team-1' }

    expect(
      await enqueueSlackDecisionReconcileRetry({
        requestId: 'req-blank',
        sessionId: '  ',
        ownerUserId: 'owner-1',
        teamId: 'team-1',
        ref,
      }),
    ).toBe(false)
    expect(
      await enqueueSlackDecisionReconcileRetry({
        requestId: 'req-blank',
        sessionId: 'sess-1',
        ownerUserId: '',
        teamId: 'team-1',
        ref,
      }),
    ).toBe(false)
    expect(retryStore.size).toBe(0)

    // Inject a legacy job missing sessionId directly into the outbox.
    const legacyId = `${ref.workspaceId}:${ref.channel}:${ref.ts}:req-legacy`

    retryStore.set(legacyId, {
      _id: legacyId,
      requestId: 'req-legacy',
      sessionId: '',
      ownerUserId: '',
      teamId: 'team-1',
      question: 'Leaked fallback?',
      ref,
      fallbackResolution: { source: 'mexerica', kind: 'dismissed' },
      enqueueToken: 'legacy-tok',
      attempts: 0,
      nextAttemptAt: new Date(0),
      expiresAt: new Date(Date.now() + 60_000),
      updatedAt: new Date(),
    })

    const dropped = await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 1_000))

    expect(dropped).toBe(1)
    expect(retryStore.size).toBe(0)
    expect(slackMessagesSent).toEqual([])
  })

  test('orphan post hitting lock timeout during revision change attaches ref and refreshes card on durable retry', async () => {
    const ref: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.orphan-attach',
      threadTs: '1700.0',
      teamId: 'team-1',
    }
    const cardKey = `${ref.workspaceId}:${ref.channel}:${ref.ts}`

    // Revision bumped from 0 -> 1 while chat.postMessage was in flight, so ref is not recorded yet.
    sharedConversation = {
      sessionId: 'sess-orphan',
      userId: 'owner-orphan',
      teamId: 'team-1',
      inputRequests: [
        {
          id: 'req-orphan',
          category: 'approval',
          question: 'Updated question v2?',
          options: ['Approve v2', 'Cancel'],
          askedAt: new Date(),
          status: 'open',
          revision: 1,
          slackMessages: [],
        },
      ],
      closedInputRequests: [],
    } as unknown as AgentConversation

    // Hold the card lock so reconcileOrphanedPost hits slack_card_lock_timeout before recording ref.
    lockStore.set(cardKey, {
      _id: cardKey,
      owner: 'busy-replica',
      until: new Date(Date.now() + 10_000),
    })

    const immediate = await reconcileOrphanedPost({
      sessionId: 'sess-orphan',
      ownerUserId: 'owner-orphan',
      teamId: 'team-1',
      request: {
        id: 'req-orphan',
        category: 'approval',
        question: 'Original question v1?',
        options: ['Approve v1', 'Cancel'],
        askedAt: new Date(),
        status: 'open',
        revision: 0,
      },
      ref,
      allowRefreshOpen: true,
      lockOptions: { owner: 'orphan-publisher', waitBudgetMs: 25 },
    })

    expect(immediate).toBeNull()
    expect(slackMessagesSent).toEqual([])
    expect(retryStore.size).toBe(1)
    const [queued] = [...retryStore.values()]

    expect(queued?.kind).toBe('orphan_open')
    expect(queued?.sessionId).toBe('sess-orphan')
    expect(queued?.ownerUserId).toBe('owner-orphan')

    // Release lock and run retry sweep: worker attaches ref to revision 1 and updates the Slack card.
    lockStore.delete(cardKey)
    const settled = await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 5_000))

    expect(settled).toBe(1)
    expect(retryStore.size).toBe(0)
    expect(sharedConversation.inputRequests?.[0]?.slackMessages).toEqual([ref])
    expect(slackMessagesSent).toHaveLength(1)
    expect(slackMessagesSent[0]?.text).toBe('Decision needed: Updated question v2?')
    const actionsBlock = (
      slackMessagesSent[0]?.blocks as { type: string; elements?: { value: string }[] }[]
    ).find((block) => block.type === 'actions')

    expect(parseDecisionChoiceValue(actionsBlock?.elements?.[0]?.value ?? '')?.revision).toBe(1)
  })

  test('orphan_open and orphan_closed retries drop via CAS when session thread binding moved (1.1 -> 2.2) or is unbound', async () => {
    // Session moved to thread 2.2 in the exact same workspace & channel.
    activeSlackThread = {
      slackWorkspaceId: 'T1',
      slackChannelId: 'C1',
      slackThreadTs: '2.2',
      teamId: 'team-1',
    }
    const oldOpenRef: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1.91',
      threadTs: '1.1',
      teamId: 'team-1',
    }
    const oldClosedRef: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1.92',
      threadTs: '1.1',
      teamId: 'team-1',
    }

    sharedConversation = {
      sessionId: 'sess-moved',
      userId: 'owner-moved',
      teamId: 'team-1',
      inputRequests: [
        {
          id: 'req-open-moved',
          category: 'approval',
          question: 'Approve?',
          options: ['Yes', 'No'],
          askedAt: new Date(),
          status: 'open',
          revision: 1,
          slackMessages: [],
        },
      ],
      closedInputRequests: [
        {
          id: 'req-closed-moved',
          question: 'Deploy?',
          outcome: 'answered',
          resolution: { source: 'mexerica', kind: 'dismissed' },
          slackMessages: [],
        },
      ],
    } as unknown as AgentConversation

    await enqueueSlackDecisionReconcileRetry({
      requestId: 'req-open-moved',
      sessionId: 'sess-moved',
      ownerUserId: 'owner-moved',
      teamId: 'team-1',
      kind: 'orphan_open',
      ref: oldOpenRef,
      delayMs: 0,
    })
    await enqueueSlackDecisionReconcileRetry({
      requestId: 'req-closed-moved',
      sessionId: 'sess-moved',
      ownerUserId: 'owner-moved',
      teamId: 'team-1',
      kind: 'orphan_closed',
      ref: oldClosedRef,
      fallbackResolution: { source: 'mexerica', kind: 'dismissed' },
      delayMs: 0,
    })

    const droppedMoved = await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 1_000))

    expect(droppedMoved).toBe(2)
    expect(retryStore.size).toBe(0)
    expect(sharedConversation.inputRequests?.[0]?.slackMessages).toEqual([])
    expect(sharedConversation.closedInputRequests?.[0]?.slackMessages).toEqual([])
    expect(slackMessagesSent).toEqual([])

    // Also verify unbound session (thread === null) drops without attaching or updating.
    activeSlackThread = null
    await enqueueSlackDecisionReconcileRetry({
      requestId: 'req-open-moved',
      sessionId: 'sess-moved',
      ownerUserId: 'owner-moved',
      teamId: 'team-1',
      kind: 'orphan_open',
      ref: oldOpenRef,
      delayMs: 0,
    })
    const droppedUnbound = await processDueSlackDecisionReconcileRetries(
      new Date(Date.now() + 1_000),
    )

    expect(droppedUnbound).toBe(1)
    expect(retryStore.size).toBe(0)
    expect(sharedConversation.inputRequests?.[0]?.slackMessages).toEqual([])
    expect(slackMessagesSent).toEqual([])
  })

  test('transient Mongo write failure persisting orphan ref reschedules both orphan_open and orphan_closed and succeeds on next sweep without double-posting', async () => {
    const openRef: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.db-open',
      threadTs: '1700.0',
      teamId: 'team-1',
    }
    const closedRef: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.db-closed',
      threadTs: '1700.0',
      teamId: 'team-1',
    }

    sharedConversation = {
      sessionId: 'sess-write-retry',
      userId: 'owner-write-retry',
      teamId: 'team-1',
      inputRequests: [
        {
          id: 'req-write-open',
          category: 'approval',
          question: 'Ship v3?',
          options: ['Ship', 'Cancel'],
          askedAt: new Date(),
          status: 'open',
          revision: 1,
          slackMessages: [],
        },
      ],
      closedInputRequests: [
        {
          id: 'req-write-closed',
          question: 'Old question?',
          outcome: 'answered',
          resolution: { source: 'mexerica', kind: 'dismissed' },
          slackMessages: [],
        },
      ],
    } as unknown as AgentConversation

    // 1) orphan_open: transient DB error during ref persistence -> rescheduled (not dropped, not posted).
    const openJobId = `${openRef.workspaceId}:${openRef.channel}:${openRef.ts}:req-write-open`

    await enqueueSlackDecisionReconcileRetry({
      requestId: 'req-write-open',
      sessionId: 'sess-write-retry',
      ownerUserId: 'owner-write-retry',
      teamId: 'team-1',
      kind: 'orphan_open',
      ref: openRef,
      delayMs: 0,
    })
    failNextConversationWrite = true
    expect(await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 1_000))).toBe(0)
    expect(retryStore.size).toBe(1)
    expect(retryStore.get(openJobId)?.attempts).toBe(1)
    expect(sharedConversation.inputRequests?.[0]?.slackMessages).toEqual([])
    expect(slackMessagesSent).toEqual([])

    // Next sweep succeeds: persists ref and posts exactly once.
    expect(await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 60_000))).toBe(1)
    expect(retryStore.size).toBe(0)
    expect(sharedConversation.inputRequests?.[0]?.slackMessages).toEqual([openRef])
    expect(slackMessagesSent).toHaveLength(1)
    expect(slackMessagesSent[0]?.text).toBe('Decision needed: Ship v3?')

    // 2) orphan_closed: transient DB error during closed ref persistence -> rescheduled (not dropped, not posted).
    slackMessagesSent.length = 0
    const closedJobId = `${closedRef.workspaceId}:${closedRef.channel}:${closedRef.ts}:req-write-closed`

    await enqueueSlackDecisionReconcileRetry({
      requestId: 'req-write-closed',
      sessionId: 'sess-write-retry',
      ownerUserId: 'owner-write-retry',
      teamId: 'team-1',
      kind: 'orphan_closed',
      ref: closedRef,
      fallbackResolution: { source: 'mexerica', kind: 'dismissed' },
      delayMs: 0,
    })
    failNextClosedAttachWrite = true
    expect(await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 1_000))).toBe(0)
    expect(retryStore.size).toBe(1)
    expect(retryStore.get(closedJobId)?.attempts).toBe(1)
    expect(sharedConversation.closedInputRequests?.[0]?.slackMessages).toEqual([])
    expect(slackMessagesSent).toEqual([])

    // Next sweep succeeds: persists closed ref and updates Slack card exactly once.
    expect(await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 60_000))).toBe(1)
    expect(retryStore.size).toBe(0)
    expect(sharedConversation.closedInputRequests?.[0]?.slackMessages).toEqual([closedRef])
    expect(slackMessagesSent).toHaveLength(1)
    expect(slackMessagesSent[0]?.text).toBe('Dismissed in Mexerica')
  })

  test('orphan_closed retry transitions to open attach/render when reopened before sweep or concurrently right before $addToSet, and drops when gone', async () => {
    // 1) Request reopened BEFORE sweep runs on orphan_closed -> attaches to live open revision & renders open card.
    const refBefore: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.reopen-before',
      threadTs: '1700.0',
      teamId: 'team-1',
    }

    sharedConversation = {
      sessionId: 'sess-reopen',
      userId: 'owner-reopen',
      teamId: 'team-1',
      inputRequests: [
        {
          id: 'req-reopen-before',
          category: 'approval',
          question: 'Reopened question v2?',
          options: ['Proceed', 'Stop'],
          askedAt: new Date(),
          status: 'open',
          revision: 2,
          slackMessages: [],
        },
      ],
      closedInputRequests: [],
    } as unknown as AgentConversation

    await enqueueSlackDecisionReconcileRetry({
      requestId: 'req-reopen-before',
      sessionId: 'sess-reopen',
      ownerUserId: 'owner-reopen',
      teamId: 'team-1',
      kind: 'orphan_closed',
      ref: refBefore,
      fallbackResolution: { source: 'mexerica', kind: 'dismissed' },
      delayMs: 0,
    })

    expect(await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 1_000))).toBe(1)
    expect(retryStore.size).toBe(0)
    expect(sharedConversation.inputRequests?.[0]?.slackMessages).toEqual([refBefore])
    expect(slackMessagesSent).toHaveLength(1)
    expect(slackMessagesSent[0]?.text).toBe('Decision needed: Reopened question v2?')
    const actionsBefore = (
      slackMessagesSent[0]?.blocks as { type: string; elements?: { value: string }[] }[]
    ).find((block) => block.type === 'actions')

    expect(parseDecisionChoiceValue(actionsBefore?.elements?.[0]?.value ?? '')?.revision).toBe(2)

    // 2) Request reopened CONCURRENTLY right before closedInputRequests.$addToSet (matchedCount === 0):
    // must NOT send Dismissed in Mexerica; re-resolves under lock to attach & render the open revision.
    slackMessagesSent.length = 0
    const refRace: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.reopen-race',
      threadTs: '1700.0',
      teamId: 'team-1',
    }

    sharedConversation = {
      sessionId: 'sess-reopen-race',
      userId: 'owner-reopen',
      teamId: 'team-1',
      inputRequests: [],
      closedInputRequests: [
        {
          id: 'req-reopen-race',
          question: 'Concurrent reopen?',
          outcome: 'answered',
          resolution: { source: 'mexerica', kind: 'dismissed' },
          slackMessages: [],
        },
      ],
    } as unknown as AgentConversation

    onBeforeClosedAttach = () => {
      // Simulate reopenInputRequest pulling from closedInputRequests into inputRequests right before $addToSet.
      sharedConversation = {
        sessionId: 'sess-reopen-race',
        userId: 'owner-reopen',
        teamId: 'team-1',
        inputRequests: [
          {
            id: 'req-reopen-race',
            category: 'approval',
            question: 'Concurrent reopen v3?',
            options: ['Approve', 'Reject'],
            askedAt: new Date(),
            status: 'open',
            revision: 3,
            slackMessages: [],
          },
        ],
        closedInputRequests: [],
      } as unknown as AgentConversation
    }

    await enqueueSlackDecisionReconcileRetry({
      requestId: 'req-reopen-race',
      sessionId: 'sess-reopen-race',
      ownerUserId: 'owner-reopen',
      teamId: 'team-1',
      kind: 'orphan_closed',
      ref: refRace,
      fallbackResolution: { source: 'mexerica', kind: 'dismissed' },
      delayMs: 0,
    })

    expect(await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 1_000))).toBe(1)
    expect(retryStore.size).toBe(0)
    expect(sharedConversation.inputRequests?.[0]?.slackMessages).toEqual([refRace])
    expect(slackMessagesSent).toHaveLength(1)
    expect(slackMessagesSent[0]?.text).toBe('Decision needed: Concurrent reopen v3?')
    expect(slackMessagesSent.some((m) => m.text.includes('Dismissed'))).toBe(false)
    const actionsRace = (
      slackMessagesSent[0]?.blocks as { type: string; elements?: { value: string }[] }[]
    ).find((block) => block.type === 'actions')

    expect(parseDecisionChoiceValue(actionsRace?.elements?.[0]?.value ?? '')?.revision).toBe(3)

    // 3) Closed record vanishes before $addToSet and request is genuinely gone -> CAS drop with 0 Slack calls.
    slackMessagesSent.length = 0
    const refGone: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.reopen-gone',
      threadTs: '1700.0',
      teamId: 'team-1',
    }

    sharedConversation = {
      sessionId: 'sess-reopen-gone',
      userId: 'owner-reopen',
      teamId: 'team-1',
      inputRequests: [],
      closedInputRequests: [
        {
          id: 'req-reopen-gone',
          question: 'Vanished?',
          outcome: 'answered',
          resolution: { source: 'mexerica', kind: 'dismissed' },
          slackMessages: [],
        },
      ],
    } as unknown as AgentConversation

    onBeforeClosedAttach = () => {
      sharedConversation = {
        sessionId: 'sess-reopen-gone',
        userId: 'owner-reopen',
        teamId: 'team-1',
        inputRequests: [],
        closedInputRequests: [],
      } as unknown as AgentConversation
    }

    await enqueueSlackDecisionReconcileRetry({
      requestId: 'req-reopen-gone',
      sessionId: 'sess-reopen-gone',
      ownerUserId: 'owner-reopen',
      teamId: 'team-1',
      kind: 'orphan_closed',
      ref: refGone,
      fallbackResolution: { source: 'mexerica', kind: 'dismissed' },
      delayMs: 0,
    })

    expect(await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 1_000))).toBe(1)
    expect(retryStore.size).toBe(0)
    expect(slackMessagesSent).toEqual([])
  })

  test('reopenInputRequest right after closedInputRequests.$addToSet (matchedCount: 1) preserves slackMessages ref and renders open card in strict order', async () => {
    const ref: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.after-addtoset',
      threadTs: '1700.0',
      teamId: 'team-1',
    }

    sharedConversation = {
      sessionId: 'sess-after-add',
      userId: 'owner-after-add',
      teamId: 'team-1',
      inputRequests: [],
      closedInputRequests: [
        {
          id: 'req-after-add',
          question: 'Deploy after reopen?',
          outcome: 'answered',
          resolution: { source: 'mexerica', kind: 'dismissed' },
          slackMessages: [],
        },
      ],
    } as unknown as AgentConversation

    // Right AFTER closedInputRequests.$addToSet succeeds (matchedCount: 1) and BEFORE chat.update,
    // a concurrent reopenInputRequest starts from an independent async context (no inherited ALS lock)
    // with the original snapshot that had NO slackMessages ref.
    let signalClosedAttached!: () => void
    const closedAttached = new Promise<void>((resolve) => {
      signalClosedAttached = resolve
    })
    const reopenState = { committed: false }

    onAfterClosedAttach = () => {
      signalClosedAttached()
    }

    await enqueueSlackDecisionReconcileRetry({
      requestId: 'req-after-add',
      sessionId: 'sess-after-add',
      ownerUserId: 'owner-after-add',
      teamId: 'team-1',
      kind: 'orphan_closed',
      ref,
      fallbackResolution: { source: 'mexerica', kind: 'dismissed' },
      delayMs: 0,
    })

    // Worker holds the shared req lock through chat.update so reopen blocks until worker releases,
    // then reopen merges the attached ref from closedInputRequests and reconciles open revision 4.
    const sweepPromise = processDueSlackDecisionReconcileRetries(new Date(Date.now() + 1_000))

    await closedAttached
    const reopenPromise = reopenInputRequest('sess-after-add', 'owner-after-add', {
      id: 'req-after-add',
      category: 'approval',
      question: 'Deploy after reopen?',
      options: ['Deploy', 'Cancel'],
      askedAt: new Date(),
      status: 'open',
      revision: 4,
    }).then(() => {
      reopenState.committed = true
    })

    await sweepPromise
    expect(reopenState.committed).toBe(false)
    await reopenPromise
    expect(reopenState.committed).toBe(true)
    await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 1_000))

    expect(sharedConversation.closedInputRequests).toEqual([])
    expect(sharedConversation.inputRequests?.[0]?.slackMessages).toEqual([ref])
    expect(slackMessagesSent.length).toBeGreaterThanOrEqual(1)
    expect(slackMessagesSent.at(-1)?.text).toBe('Decision needed: Deploy after reopen?')
    const actionsBlock = (
      slackMessagesSent.at(-1)?.blocks as { type: string; elements?: { value: string }[] }[]
    ).find((block) => block.type === 'actions')

    expect(parseDecisionChoiceValue(actionsBlock?.elements?.[0]?.value ?? '')?.revision).toBe(4)

    // Also verify symmetric close race: request dismissed right AFTER inputRequests.$push (matchedCount: 1)
    // renders Dismissed in Mexerica instead of stale open buttons.
    slackMessagesSent.length = 0
    retryStore.clear()
    const refCloseRace: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.after-push',
      threadTs: '1700.0',
      teamId: 'team-1',
    }

    sharedConversation = {
      sessionId: 'sess-after-push',
      userId: 'owner-after-push',
      teamId: 'team-1',
      inputRequests: [
        {
          id: 'req-after-push',
          category: 'approval',
          question: 'Ship before dismiss?',
          options: ['Ship', 'Cancel'],
          askedAt: new Date(),
          status: 'open',
          revision: 1,
          slackMessages: [],
        },
      ],
      closedInputRequests: [],
    } as unknown as AgentConversation

    onAfterOpenAttach = () => {
      sharedConversation = {
        sessionId: 'sess-after-push',
        userId: 'owner-after-push',
        teamId: 'team-1',
        inputRequests: [],
        closedInputRequests: [
          {
            id: 'req-after-push',
            question: 'Ship before dismiss?',
            outcome: 'answered',
            resolution: { source: 'mexerica', kind: 'dismissed' },
            slackMessages: [refCloseRace],
          },
        ],
      } as unknown as AgentConversation
    }

    await enqueueSlackDecisionReconcileRetry({
      requestId: 'req-after-push',
      sessionId: 'sess-after-push',
      ownerUserId: 'owner-after-push',
      teamId: 'team-1',
      kind: 'orphan_open',
      ref: refCloseRace,
      delayMs: 0,
    })

    expect(await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 1_000))).toBe(1)
    expect(retryStore.size).toBe(0)
    expect(slackMessagesSent).toHaveLength(1)
    expect(slackMessagesSent[0]?.text).toBe('Dismissed in Mexerica')
    expect(JSON.stringify(slackMessagesSent[0]?.blocks)).not.toContain('"actions"')
  })

  test('multi-replica: stale local cardProgress.closed on Replica A does not block open revision 2 after Replica B reopens in MongoDB', async () => {
    const ref: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.cross-replica-reopen',
      threadTs: '1700.0',
      teamId: 'team-1',
    }

    // Replica A closes the request and caches closed: true in Replica A local cardProgress.
    sharedConversation = {
      sessionId: 'sess-cross-replica',
      userId: 'owner-cross-replica',
      teamId: 'team-1',
      inputRequests: [],
      closedInputRequests: [
        {
          id: 'req-cross-replica',
          question: 'Initial question?',
          outcome: 'answered',
          resolution: { source: 'mexerica', kind: 'dismissed' },
          slackMessages: [ref],
        },
      ],
    } as unknown as AgentConversation

    await reconcileSlackDecisionCards(
      {
        id: 'req-cross-replica',
        sessionId: 'sess-cross-replica',
        ownerUserId: 'owner-cross-replica',
        teamId: 'team-1',
        question: 'Initial question?',
        slackMessages: [ref],
      },
      { source: 'mexerica', kind: 'dismissed' },
    )
    expect(slackMessagesSent).toHaveLength(1)
    expect(slackMessagesSent[0]?.text).toBe('Dismissed in Mexerica')

    // Replica B reopens and Replica A edits to revision 2 WITHOUT calling resetCardProgress on Replica A.
    slackMessagesSent.length = 0
    sharedConversation = {
      sessionId: 'sess-cross-replica',
      userId: 'owner-cross-replica',
      teamId: 'team-1',
      inputRequests: [
        {
          id: 'req-cross-replica',
          category: 'approval',
          question: 'Edited question rev 2?',
          options: ['Approve v2', 'Reject v2'],
          askedAt: new Date(),
          status: 'open',
          revision: 2,
          slackMessages: [ref],
        },
      ],
      closedInputRequests: [],
    } as unknown as AgentConversation

    await refreshSingleSlackDecisionCard({
      sessionId: 'sess-cross-replica',
      ownerUserId: 'owner-cross-replica',
      teamId: 'team-1',
      requestId: 'req-cross-replica',
      ref,
    })

    expect(slackMessagesSent).toHaveLength(1)
    expect(slackMessagesSent[0]?.text).toBe('Decision needed: Edited question rev 2?')
    const actionsBlock = (
      slackMessagesSent[0]?.blocks as { type: string; elements?: { value: string }[] }[]
    ).find((block) => block.type === 'actions')

    expect(parseDecisionChoiceValue(actionsBlock?.elements?.[0]?.value ?? '')?.revision).toBe(2)
  })

  test('sweep paused after post-attach re-read before chat.update strictly serializes with reopenInputRequest and never sends Dismissed after reopen commits', async () => {
    // Part A: Sweep holds the shared request lock while paused before chat.update; concurrent
    // reopenInputRequest blocks until sweep finishes, so Dismissed is never delivered after reopen commits.
    const refA: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.pause-active-lease',
      threadTs: '1700.0',
      teamId: 'team-1',
    }

    sharedConversation = {
      sessionId: 'sess-pause-a',
      userId: 'owner-pause-a',
      teamId: 'team-1',
      inputRequests: [],
      closedInputRequests: [
        {
          id: 'req-pause-a',
          question: 'Deploy A?',
          outcome: 'answered',
          resolution: { source: 'mexerica', kind: 'dismissed' },
          slackMessages: [],
        },
      ],
    } as unknown as AgentConversation

    let getCount = 0
    let reachedPostAttachRead!: () => void
    let resumeSweep!: () => void
    const postAttachReadReached = new Promise<void>((resolve) => {
      reachedPostAttachRead = resolve
    })
    const sweepGate = new Promise<void>((resolve) => {
      resumeSweep = resolve
    })

    onGetConversation = async () => {
      getCount += 1
      if (getCount === 2) {
        reachedPostAttachRead()
        await sweepGate
      }
    }

    await enqueueSlackDecisionReconcileRetry({
      requestId: 'req-pause-a',
      sessionId: 'sess-pause-a',
      ownerUserId: 'owner-pause-a',
      teamId: 'team-1',
      kind: 'orphan_closed',
      ref: refA,
      fallbackResolution: { source: 'mexerica', kind: 'dismissed' },
      delayMs: 0,
    })

    const sweepPromise = processDueSlackDecisionReconcileRetries(new Date(Date.now() + 1_000))

    await postAttachReadReached
    let reopenFinished = false
    const reopenPromise = reopenInputRequest('sess-pause-a', 'owner-pause-a', {
      id: 'req-pause-a',
      category: 'approval',
      question: 'Deploy A?',
      options: ['Deploy', 'Cancel'],
      askedAt: new Date(),
      status: 'open',
      revision: 3,
    }).then(() => {
      reopenFinished = true
    })

    // Give reopenInputRequest time to attempt acquiring the shared request lock: it must stay blocked.
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(reopenFinished).toBe(false)
    expect(sharedConversation.inputRequests).toEqual([])

    // Resume sweep: Dismissed is delivered while the request is still closed, then reopen commits & restores open card.
    resumeSweep()
    await sweepPromise
    expect(slackMessagesSent.map((m) => m.text)).toEqual(['Dismissed in Mexerica'])
    await reopenPromise
    expect(sharedConversation.closedInputRequests).toEqual([])
    expect(sharedConversation.inputRequests?.[0]?.slackMessages).toEqual([refA])
    await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 1_000))
    expect(slackMessagesSent.at(-1)?.text).toBe('Decision needed: Deploy A?')

    // Part B: Sweep pauses before chat.update long enough that its request lease expires and
    // reopenInputRequest takes over; resuming sweep aborts on verifyLease with zero Dismissed sent.
    slackMessagesSent.length = 0
    retryStore.clear()
    const refB: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.pause-expired-lease',
      threadTs: '1700.0',
      teamId: 'team-1',
    }

    const setShared = (next: AgentConversation) => {
      sharedConversation = next
    }

    setShared({
      sessionId: 'sess-pause-b',
      userId: 'owner-pause-b',
      teamId: 'team-1',
      inputRequests: [],
      closedInputRequests: [
        {
          id: 'req-pause-b',
          question: 'Deploy B?',
          outcome: 'answered',
          resolution: { source: 'mexerica', kind: 'dismissed' },
          slackMessages: [],
        },
      ],
    } as unknown as AgentConversation)

    getCount = 0
    let reachedPauseB!: () => void
    let resumeSweepB!: () => void
    const pauseBReached = new Promise<void>((resolve) => {
      reachedPauseB = resolve
    })
    const sweepGateB = new Promise<void>((resolve) => {
      resumeSweepB = resolve
    })

    onGetConversation = async () => {
      getCount += 1
      if (getCount === 2) {
        reachedPauseB()
        await sweepGateB
      }
    }

    await enqueueSlackDecisionReconcileRetry({
      requestId: 'req-pause-b',
      sessionId: 'sess-pause-b',
      ownerUserId: 'owner-pause-b',
      teamId: 'team-1',
      kind: 'orphan_closed',
      ref: refB,
      fallbackResolution: { source: 'mexerica', kind: 'dismissed' },
      delayMs: 0,
    })

    const sweepPromiseB = processDueSlackDecisionReconcileRetries(new Date(Date.now() + 1_000))

    await pauseBReached
    // Simulate lease expiry on the request lock so reopenInputRequest steals it from another replica.
    const reqLockKey = 'req:sess-pause-b:req-pause-b'
    const existingReqLock = lockStore.get(reqLockKey)

    expect(existingReqLock).toBeDefined()
    lockStore.set(reqLockKey, {
      _id: reqLockKey,
      owner: existingReqLock!.owner,
      until: new Date(Date.now() - 1_000),
    })

    // Reopen runs and commits in MongoDB, preserving refB and taking over ownership.
    // Bypass the in-process cardQueues for this replica simulation by mutating via MongoDB lock takeover:
    const takeoverRow = {
      _id: reqLockKey,
      owner: 'replica-b-reopen',
      until: new Date(Date.now() + 15_000),
    }

    lockStore.set(reqLockKey, takeoverRow)
    setShared({
      sessionId: 'sess-pause-b',
      userId: 'owner-pause-b',
      teamId: 'team-1',
      inputRequests: [
        {
          id: 'req-pause-b',
          category: 'approval',
          question: 'Deploy B?',
          options: ['Deploy', 'Cancel'],
          askedAt: new Date(),
          status: 'open',
          revision: 5,
          slackMessages: [refB],
        },
      ],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    lockStore.delete(reqLockKey)

    // Resume stale paused sweep on Replica A: verifyLease detects lost request lock and aborts without sending Dismissed!
    resumeSweepB()
    await sweepPromiseB
    expect(slackMessagesSent).toEqual([])

    // Delayed reconcileSlackDecisionCards after reopen also observes live open state and skips Dismissed.
    await reconcileSlackDecisionCards(
      {
        id: 'req-pause-b',
        sessionId: 'sess-pause-b',
        ownerUserId: 'owner-pause-b',
        teamId: 'team-1',
        question: 'Deploy B?',
        slackMessages: [refB],
      },
      { source: 'mexerica', kind: 'dismissed' },
    )
    expect(slackMessagesSent).toEqual([])
  })

  test('atomic lock-token fence rejects superseded reopenInputRequest and closeInputRequestRecord without mutating MongoDB', async () => {
    const ref: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.fence-reopen',
      threadTs: '1700.0',
      teamId: 'team-1',
    }
    const setShared = (next: AgentConversation) => {
      sharedConversation = next
    }

    setShared({
      sessionId: 'sess-fence-reopen',
      userId: 'owner-fence',
      teamId: 'team-1',
      inputRequests: [],
      closedInputRequests: [
        {
          id: 'req-fence-reopen',
          question: 'Fence reopen?',
          outcome: 'answered',
          resolution: { source: 'mexerica', kind: 'dismissed' },
          slackMessages: [ref],
        },
      ],
    } as unknown as AgentConversation)

    // Replica A acquires req lock, pauses during findOne, and Replica B steals the lock token.
    onConversationFindOne = () => {
      const reqKey = 'req:sess-fence-reopen:req-fence-reopen'

      lockStore.set(reqKey, {
        _id: reqKey,
        owner: 'replica-b-owner',
        until: new Date(Date.now() + 15_000),
      })
    }

    await expect(
      reopenInputRequest('sess-fence-reopen', 'owner-fence', {
        id: 'req-fence-reopen',
        category: 'approval',
        question: 'Fence reopen?',
        options: ['Yes', 'No'],
        askedAt: new Date(),
        status: 'open',
        revision: 1,
      }),
    ).rejects.toMatchObject({ code: 'slack_card_lock_lost' })

    expect(sharedConversation?.inputRequests).toEqual([])
    expect(sharedConversation?.closedInputRequests).toHaveLength(1)
    expect(retryStore.size).toBe(0)

    // Same atomic lock-token fence on closeInputRequestRecord: stolen token aborts with zero mutation.
    lockStore.clear()
    setShared({
      sessionId: 'sess-fence-close',
      userId: 'owner-fence',
      teamId: 'team-1',
      inputRequests: [
        {
          id: 'req-fence-close',
          category: 'approval',
          question: 'Fence close?',
          options: ['Yes', 'No'],
          askedAt: new Date(),
          status: 'open',
          revision: 1,
          slackMessages: [ref],
        },
      ],
      closedInputRequests: [],
    } as unknown as AgentConversation)

    onConversationFindOne = () => {
      const reqKey = 'req:sess-fence-close:req-fence-close'

      lockStore.set(reqKey, {
        _id: reqKey,
        owner: 'replica-b-owner',
        until: new Date(Date.now() + 15_000),
      })
    }

    await expect(
      closeInputRequestRecord(
        {
          sessionId: 'sess-fence-close',
          userId: 'owner-fence',
          'inputRequests.id': 'req-fence-close',
        },
        'req-fence-close',
        'answered',
      ),
    ).rejects.toMatchObject({ code: 'slack_card_lock_lost' })

    expect(sharedConversation?.inputRequests).toHaveLength(1)
    expect(sharedConversation?.closedInputRequests).toEqual([])
  })

  test('concludeChatConnect acquires request lock before withTransaction, avoids ALS deadlock, and fences stolen lease', async () => {
    const ref: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.mcp-tx',
      threadTs: '1700.0',
      teamId: 'team-1',
    }
    const setShared = (next: AgentConversation) => {
      sharedConversation = next
    }

    setShared({
      sessionId: 'sess-mcp-tx',
      userId: 'owner-mcp',
      teamId: 'team-1',
      inputRequests: [
        {
          id: 'req-mcp-tx',
          category: 'approval',
          question: 'Connect MCP?',
          options: ['Connect'],
          askedAt: new Date(),
          status: 'open',
          revision: 1,
          slackMessages: [ref],
        },
      ],
      closedInputRequests: [],
    } as unknown as AgentConversation)

    const txState = { entered: false }

    onWithTransaction = () => {
      txState.entered = true
    }

    // Hold the request lock externally (simulating an in-flight open refresh on another replica).
    let releaseOuter!: () => void
    const outerGate = new Promise<void>((resolve) => {
      releaseOuter = resolve
    })
    let outerAcquired!: () => void
    const outerReady = new Promise<void>((resolve) => {
      outerAcquired = resolve
    })

    const outerHolder = withDistributedSlackCardLock(
      'req:sess-mcp-tx:req-mcp-tx',
      async () => {
        outerAcquired()
        await outerGate
      },
      { owner: 'replica-open-refresh' },
    )

    await outerReady
    const concludePromise = concludeChatConnect({
      sessionId: 'sess-mcp-tx',
      requestId: 'req-mcp-tx',
      serverId: null,
      botIds: [],
      userId: 'owner-mcp',
      teamId: 'team-1',
      pending: () => ({ text: 'Connected' }) as never,
    })

    await sleep(40)
    expect(txState.entered).toBe(false)

    releaseOuter()
    await outerHolder
    const selected = await concludePromise

    expect(txState.entered).toBe(true)
    expect(selected).toEqual([])
    expect(sharedConversation?.inputRequests).toEqual([])
    expect(sharedConversation?.closedInputRequests).toHaveLength(1)

    // Also verify concludeChatConnect aborts cleanly if its request lease is stolen before tx commits.
    lockStore.clear()
    setShared({
      sessionId: 'sess-mcp-stolen',
      userId: 'owner-mcp',
      teamId: 'team-1',
      inputRequests: [
        {
          id: 'req-mcp-stolen',
          category: 'approval',
          question: 'Connect MCP stolen?',
          options: ['Connect'],
          askedAt: new Date(),
          status: 'open',
          revision: 1,
          slackMessages: [ref],
        },
      ],
      closedInputRequests: [],
    } as unknown as AgentConversation)

    onWithTransaction = () => {
      const reqKey = 'req:sess-mcp-stolen:req-mcp-stolen'

      lockStore.set(reqKey, {
        _id: reqKey,
        owner: 'replica-b-takeover',
        until: new Date(Date.now() + 15_000),
      })
    }

    await expect(
      concludeChatConnect({
        sessionId: 'sess-mcp-stolen',
        requestId: 'req-mcp-stolen',
        serverId: null,
        botIds: [],
        userId: 'owner-mcp',
        teamId: 'team-1',
        pending: () => ({ text: 'Connected' }) as never,
      }),
    ).rejects.toMatchObject({ code: 'slack_card_lock_lost' })

    expect(sharedConversation?.inputRequests).toHaveLength(1)
    expect(sharedConversation?.closedInputRequests).toEqual([])
  })

  test('reconcileSlackDecisionCards retries on transient DB error without posting and uses live closed resolution instead of stale dismissed', async () => {
    const ref: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.reconcile-live',
      threadTs: '1700.0',
      teamId: 'team-1',
    }
    const setShared = (next: AgentConversation) => {
      sharedConversation = next
    }

    setShared({
      sessionId: 'sess-rec-err',
      userId: 'owner-rec',
      teamId: 'team-1',
      inputRequests: [
        {
          id: 'req-rec-err',
          category: 'approval',
          question: 'Reopened question?',
          options: ['Yes', 'No'],
          askedAt: new Date(),
          status: 'open',
          revision: 2,
          slackMessages: [ref],
        },
      ],
      closedInputRequests: [],
    } as unknown as AgentConversation)

    // Transient DB failure while reading conversation must NOT post Dismissed and must enqueue retry.
    onGetConversation = () => Promise.reject(new Error('MongoNetworkError: connection reset'))
    await reconcileSlackDecisionCards(
      {
        id: 'req-rec-err',
        sessionId: 'sess-rec-err',
        ownerUserId: 'owner-rec',
        teamId: 'team-1',
        question: 'Reopened question?',
        slackMessages: [ref],
      },
      { source: 'mexerica', kind: 'dismissed' },
    )
    expect(slackMessagesSent).toEqual([])
    expect(retryStore.size).toBe(1)

    // Request was dismissed -> reopened -> answered; delayed dismissed reconcile must preserve Answered.
    onGetConversation = null
    retryStore.clear()
    setShared({
      sessionId: 'sess-rec-answered',
      userId: 'owner-rec',
      teamId: 'team-1',
      inputRequests: [],
      closedInputRequests: [
        {
          id: 'req-rec-answered',
          question: 'Final decision?',
          outcome: 'answered',
          resolution: { source: 'mexerica', kind: 'answered' },
          slackMessages: [ref],
        },
      ],
    } as unknown as AgentConversation)

    await reconcileSlackDecisionCards(
      {
        id: 'req-rec-answered',
        sessionId: 'sess-rec-answered',
        ownerUserId: 'owner-rec',
        teamId: 'team-1',
        question: 'Final decision?',
        slackMessages: [ref],
      },
      { source: 'mexerica', kind: 'dismissed' },
    )

    expect(slackMessagesSent).toHaveLength(1)
    expect(slackMessagesSent[0]?.text).toBe('✓ Answered in Mexerica')
    expect(slackMessagesSent[0]?.text).not.toContain('Dismissed')
  })

  test('reconcileOrphanedPost with allowRefreshOpen: false never overwrites a reopened live open card with This question is no longer open', async () => {
    const refRecorded: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.orphan-open-recorded',
      threadTs: '1700.0',
      teamId: 'team-1',
    }
    const setShared = (next: AgentConversation) => {
      sharedConversation = next
    }

    // Case 1: ref is already recorded on the reopened live open request -> preserved untouched.
    setShared({
      sessionId: 'sess-orphan-open',
      userId: 'owner-orphan',
      teamId: 'team-1',
      inputRequests: [
        {
          id: 'req-orphan-open',
          category: 'approval',
          question: 'Keep buttons open?',
          options: ['Proceed', 'Stop'],
          askedAt: new Date(),
          status: 'open',
          revision: 2,
          slackMessages: [refRecorded],
        },
      ],
      closedInputRequests: [],
    } as unknown as AgentConversation)

    const kept = await reconcileOrphanedPost({
      sessionId: 'sess-orphan-open',
      ownerUserId: 'owner-orphan',
      teamId: 'team-1',
      request: {
        id: 'req-orphan-open',
        category: 'approval',
        question: 'Keep buttons open?',
        options: ['Proceed', 'Stop'],
        askedAt: new Date(),
        status: 'open',
        revision: 2,
      },
      ref: refRecorded,
      allowRefreshOpen: false,
    })

    expect(kept).toEqual(refRecorded)
    expect(slackMessagesSent).toEqual([])

    // Case 2: ref is NOT yet recorded on the reopened live open request -> attaches ref & renders open buttons.
    const refUnrecorded: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.orphan-open-unrecorded',
      threadTs: '1700.0',
      teamId: 'team-1',
    }

    setShared({
      sessionId: 'sess-orphan-open-2',
      userId: 'owner-orphan',
      teamId: 'team-1',
      inputRequests: [
        {
          id: 'req-orphan-open-2',
          category: 'approval',
          question: 'Attach reopened buttons?',
          options: ['Go', 'Wait'],
          askedAt: new Date(),
          status: 'open',
          revision: 3,
          slackMessages: [],
        },
      ],
      closedInputRequests: [],
    } as unknown as AgentConversation)

    const attached = await reconcileOrphanedPost({
      sessionId: 'sess-orphan-open-2',
      ownerUserId: 'owner-orphan',
      teamId: 'team-1',
      request: {
        id: 'req-orphan-open-2',
        category: 'approval',
        question: 'Attach reopened buttons?',
        options: ['Go', 'Wait'],
        askedAt: new Date(),
        status: 'open',
        revision: 1,
      },
      ref: refUnrecorded,
      allowRefreshOpen: false,
    })

    expect(attached).toEqual(refUnrecorded)
    expect(sharedConversation?.inputRequests?.[0]?.slackMessages).toEqual([refUnrecorded])
    expect(slackMessagesSent).toHaveLength(1)
    expect(slackMessagesSent[0]?.text).toBe('Decision needed: Attach reopened buttons?')
    expect(slackMessagesSent[0]?.text).not.toContain('no longer open')
    const actionsBlock = (
      slackMessagesSent[0]?.blocks as { type: string; elements?: { value: string }[] }[]
    ).find((block) => block.type === 'actions')

    expect(parseDecisionChoiceValue(actionsBlock?.elements?.[0]?.value ?? '')?.revision).toBe(3)
  })

  test('assertOwnedInSession preserves TransientTransactionError (WriteConflict / code 112) so withTransaction retries without losing the lease', async () => {
    const writeConflict = Object.assign(new Error('WriteConflict'), {
      code: 112,
      errorLabels: ['TransientTransactionError'],
      hasErrorLabel: (label: string) => label === 'TransientTransactionError',
    })
    let txAttempts = 0
    let committed = false
    let leaseLostAfterConflict = true

    await withDistributedSlackCardLock(
      'req:sess-wc:req-wc',
      async (lease) => {
        onLockRenew = () => Promise.reject(writeConflict)
        // Simulate MongoDB driver session.withTransaction retry loop on TransientTransactionError.
        for (let attempt = 0; attempt < 3; attempt += 1) {
          txAttempts += 1
          try {
            await lease.assertOwnedInSession({ id: 'tx-wc' } as never)
            committed = true
            break
          } catch (error) {
            const labels = (error as { errorLabels?: string[] }).errorLabels

            if (!labels?.includes('TransientTransactionError')) throw error
          }
        }
        leaseLostAfterConflict = lease.isLost() || lease.signal.aborted
      },
      { owner: 'replica-wc', leaseMs: 5_000, renewIntervalMs: 5_000, waitBudgetMs: 500 },
    )

    expect(txAttempts).toBe(2)
    expect(committed).toBe(true)
    expect(leaseLostAfterConflict).toBe(false)
  })

  test('reconcileOrphanedPost re-reads and attaches ref on concurrent revision bump, and enqueues orphan_open when bounded retries exhaust', async () => {
    // Part A: edit #2 bumps revision 1 -> 2 right before recordInputRequestSlackMessage;
    // reconcileOrphanedPost re-reads under the lock and records + renders revision 2.
    const refA: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.rev-bump-recover',
      threadTs: '1700.0',
      teamId: 'team-1',
    }

    setSharedConversation({
      sessionId: 'sess-rev-bump',
      userId: 'owner-rev',
      teamId: 'team-1',
      inputRequests: [
        {
          id: 'req-rev-bump',
          category: 'approval',
          question: 'Ship v1?',
          options: ['Yes', 'No'],
          askedAt: new Date(),
          status: 'open',
          revision: 1,
          slackMessages: [],
        },
      ],
      closedInputRequests: [],
    } as unknown as AgentConversation)

    let bumpCount = 0

    onBeforeOpenAttach = () => {
      bumpCount += 1
      if (bumpCount === 1 && sharedConversation?.inputRequests?.[0]) {
        sharedConversation.inputRequests[0].revision = 2
        sharedConversation.inputRequests[0].question = 'Ship v2?'
      }
    }

    const recorded = await reconcileOrphanedPost({
      sessionId: 'sess-rev-bump',
      ownerUserId: 'owner-rev',
      teamId: 'team-1',
      request: {
        id: 'req-rev-bump',
        category: 'approval',
        question: 'Ship v0?',
        options: ['Yes', 'No'],
        askedAt: new Date(),
        status: 'open',
        revision: 0,
      },
      ref: refA,
      allowRefreshOpen: true,
    })

    expect(recorded).toEqual(refA)
    expect(sharedConversation?.inputRequests?.[0]?.slackMessages).toEqual([refA])
    expect(slackMessagesSent).toHaveLength(1)
    expect(slackMessagesSent[0]?.text).toBe('Decision needed: Ship v2?')
    const actionsBlock = (
      slackMessagesSent[0]?.blocks as { type: string; elements?: { value: string }[] }[]
    ).find((block) => block.type === 'actions')

    expect(parseDecisionChoiceValue(actionsBlock?.elements?.[0]?.value ?? '')?.revision).toBe(2)

    // Part B: continuous concurrent revision bumps exhaust bounded attempts -> durably enqueues orphan_open.
    slackMessagesSent.length = 0
    retryStore.clear()
    const refB: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.rev-bump-exhaust',
      threadTs: '1700.0',
      teamId: 'team-1',
    }

    setSharedConversation({
      sessionId: 'sess-rev-exhaust',
      userId: 'owner-rev',
      teamId: 'team-1',
      inputRequests: [
        {
          id: 'req-rev-exhaust',
          category: 'approval',
          question: 'Ship rapidly edited?',
          options: ['Yes', 'No'],
          askedAt: new Date(),
          status: 'open',
          revision: 1,
          slackMessages: [],
        },
      ],
      closedInputRequests: [],
    } as unknown as AgentConversation)

    onBeforeOpenAttach = () => {
      if (sharedConversation?.inputRequests?.[0]) {
        sharedConversation.inputRequests[0].revision =
          (sharedConversation.inputRequests[0].revision ?? 0) + 1
      }
    }

    const exhausted = await reconcileOrphanedPost({
      sessionId: 'sess-rev-exhaust',
      ownerUserId: 'owner-rev',
      teamId: 'team-1',
      request: {
        id: 'req-rev-exhaust',
        category: 'approval',
        question: 'Ship rapidly edited?',
        options: ['Yes', 'No'],
        askedAt: new Date(),
        status: 'open',
        revision: 0,
      },
      ref: refB,
      allowRefreshOpen: true,
    })

    expect(exhausted).toBeNull()
    expect(slackMessagesSent).toEqual([])
    expect(retryStore.size).toBe(1)
    const queued = [...retryStore.values()][0]

    expect(queued?.kind).toBe('orphan_open')
    expect(queued?.ref).toEqual(refB)
  })

  test('reconcileSlackDecisionCards and updateVerifiedSlackDecisionMessages discard updates when conversation was deleted', async () => {
    const ref: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.deleted-conv',
      threadTs: '1700.0',
      teamId: 'team-1',
    }

    setSharedConversation(null)
    await reconcileSlackDecisionCards(
      {
        id: 'req-deleted',
        sessionId: 'sess-deleted',
        ownerUserId: 'owner-deleted',
        teamId: 'team-1',
        question: 'Deleted?',
        slackMessages: [ref],
      },
      { source: 'mexerica', kind: 'dismissed' },
    )
    await updateVerifiedSlackDecisionMessages({
      botToken: 'xoxb-test',
      botNuphosTeamId: 'team-1',
      slackWorkspaceId: 'T1',
      teamId: 'team-1',
      sessionId: 'sess-deleted',
      ownerUserId: 'owner-deleted',
      clickedTarget: { channel: 'C1', ts: ref.ts },
      recordedRefs: [ref],
      question: 'Deleted?',
      statusText: '✓ Answered in Slack by <@U1>',
      chosenOption: 'Approve',
      fallbackText: '✓ Answered in Slack by <@U1>: Approve',
      fallbackResolution: { source: 'slack', kind: 'answered', slackUserId: 'U1' },
      repliers: {
        reply: () => Promise.resolve(),
        reject: () => Promise.resolve(),
        ephemeral: () => Promise.resolve(),
        setBotToken: () => {
          // noop in test
        },
      },
      requestId: 'req-deleted',
    })

    expect(slackMessagesSent).toEqual([])
    expect(retryStore.size).toBe(0)
  })

  test('reconcileOrphanedPost and refreshSingleSlackDecisionCard queue durable retry on WriteConflict (code 112) in record or read', async () => {
    const writeConflictErr = Object.assign(new Error('WriteConflict'), {
      code: 112,
      errorLabels: ['TransientTransactionError'],
    })

    // Part A: WriteConflict inside recordInputRequestSlackMessage during reconcileOrphanedPost
    // (even with allowRefreshOpen: false once live open is observed) queues orphan_open with posted.ts.
    const refRecordErr: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.orphan-wc-write',
      threadTs: '1700.0',
      teamId: 'team-1',
    }

    setSharedConversation({
      sessionId: 'sess-wc-write',
      userId: 'owner-wc',
      teamId: 'team-1',
      inputRequests: [
        {
          id: 'req-wc-write',
          category: 'approval',
          question: 'Deploy under conflict?',
          options: ['Yes', 'No'],
          askedAt: new Date(),
          status: 'open',
          revision: 1,
          slackMessages: [],
        },
      ],
      closedInputRequests: [],
    } as unknown as AgentConversation)

    onBeforeOpenAttach = () => {
      throw writeConflictErr
    }

    const resWrite = await reconcileOrphanedPost({
      sessionId: 'sess-wc-write',
      ownerUserId: 'owner-wc',
      teamId: 'team-1',
      request: {
        id: 'req-wc-write',
        category: 'approval',
        question: 'Deploy under conflict?',
        options: ['Yes', 'No'],
        askedAt: new Date(),
        status: 'open',
        revision: 1,
      },
      ref: refRecordErr,
      allowRefreshOpen: false,
    })

    expect(resWrite).toBeNull()
    expect(slackMessagesSent).toEqual([])
    expect(retryStore.size).toBe(1)
    expect([...retryStore.values()][0]?.kind).toBe('orphan_open')
    expect([...retryStore.values()][0]?.ref).toEqual(refRecordErr)

    // Part B: WriteConflict inside getConversationBySessionId during reconcileOrphanedPost queues orphan_open.
    onBeforeOpenAttach = null
    retryStore.clear()
    const refReadErr: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.orphan-wc-read',
      threadTs: '1700.0',
      teamId: 'team-1',
    }

    onGetConversation = () => Promise.reject(writeConflictErr)
    const resRead = await reconcileOrphanedPost({
      sessionId: 'sess-wc-read',
      ownerUserId: 'owner-wc',
      teamId: 'team-1',
      request: {
        id: 'req-wc-read',
        category: 'approval',
        question: 'Read conflict?',
        options: ['Yes', 'No'],
        askedAt: new Date(),
        status: 'open',
        revision: 0,
      },
      ref: refReadErr,
      allowRefreshOpen: true,
    })

    expect(resRead).toBeNull()
    expect(slackMessagesSent).toEqual([])
    expect(retryStore.size).toBe(1)
    expect([...retryStore.values()][0]?.kind).toBe('orphan_open')
    expect([...retryStore.values()][0]?.ref).toEqual(refReadErr)

    // Part C: WriteConflict inside getConversationBySessionId during refreshSingleSlackDecisionCard queues retry.
    retryStore.clear()
    await refreshSingleSlackDecisionCard({
      sessionId: 'sess-wc-read',
      ownerUserId: 'owner-wc',
      teamId: 'team-1',
      requestId: 'req-wc-read',
      ref: refReadErr,
    })
    expect(slackMessagesSent).toEqual([])
    expect(retryStore.size).toBe(1)
    expect([...retryStore.values()][0]?.ref).toEqual(refReadErr)
  })

  test('reconcileOrphanedPost and refreshSingleSlackDecisionCard return early with zero bot lookups or Slack sends when conversation was deleted', async () => {
    const ref: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.orphan-deleted',
      threadTs: '1700.0',
      teamId: 'team-1',
    }

    setSharedConversation(null)
    botLookupCount = 0

    const orphanRes = await reconcileOrphanedPost({
      sessionId: 'sess-deleted-orphan',
      ownerUserId: 'owner-del',
      teamId: 'team-1',
      request: {
        id: 'req-deleted-orphan',
        category: 'approval',
        question: 'Secret deleted question?',
        options: ['Yes', 'No'],
        askedAt: new Date(),
        status: 'open',
        revision: 0,
      },
      ref,
      allowRefreshOpen: true,
    })

    expect(orphanRes).toBeNull()
    expect(botLookupCount).toBe(0)
    expect(slackMessagesSent).toEqual([])
    expect(retryStore.size).toBe(0)

    await refreshSingleSlackDecisionCard({
      sessionId: 'sess-deleted-orphan',
      ownerUserId: 'owner-del',
      teamId: 'team-1',
      requestId: 'req-deleted-orphan',
      ref,
    })
    expect(botLookupCount).toBe(0)
    expect(slackMessagesSent).toEqual([])
    expect(retryStore.size).toBe(0)
  })

  test('WriteConflict (112) during lock acquisition preserves posted.ts in outbox across publish, refresh, and sweep', async () => {
    const writeConflictErr = Object.assign(new Error('WriteConflict'), {
      code: 112,
      codeName: 'WriteConflict',
      errorLabels: ['TransientTransactionError'],
    })

    // Part A: publishDecisionToSlack loses initial record write AND hits WriteConflict acquiring recovery lock.
    nextPostTs = '1700.lock-wc-pub'
    sharedConversation = {
      sessionId: 'sess-lock-wc',
      userId: 'owner-wc',
      teamId: 'team-1',
      inputRequests: [
        {
          id: 'req-lock-wc',
          category: 'approval',
          question: 'Ship with lock conflict?',
          options: ['Yes', 'No'],
          askedAt: new Date(),
          status: 'open',
          revision: 0,
          slackMessages: [],
        },
      ],
      closedInputRequests: [],
    } as unknown as AgentConversation
    onPostSlackMessage = () => {
      failNextConversationWrite = true
      lockAcquireError = writeConflictErr
    }

    const published = await publishDecisionToSlack({
      sessionId: 'sess-lock-wc',
      ownerUserId: 'owner-wc',
      teamId: 'team-1',
      request: {
        id: 'req-lock-wc',
        category: 'approval',
        question: 'Ship with lock conflict?',
        options: ['Yes', 'No'],
        askedAt: new Date(),
        status: 'open',
        revision: 0,
      },
    })

    expect(published).toBeNull()
    expect(retryStore.size).toBe(1)
    expect([...retryStore.values()][0]?.kind).toBe('orphan_open')
    expect([...retryStore.values()][0]?.ref.ts).toBe('1700.lock-wc-pub')

    // Part B: Sweep hitting WriteConflict on lock acquisition defers WITHOUT burning attempts or deleting job.
    const settled = await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 60_000))

    expect(settled).toBe(0)
    expect(retryStore.size).toBe(1)
    expect([...retryStore.values()][0]?.attempts).toBe(0)

    // Part C: refreshSingleSlackDecisionCard hitting WriteConflict on lock acquisition queues retry cleanly.
    retryStore.clear()
    const refreshRef: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.lock-wc-refresh',
      threadTs: '1700.0',
      teamId: 'team-1',
    }

    await refreshSingleSlackDecisionCard({
      sessionId: 'sess-lock-wc',
      ownerUserId: 'owner-wc',
      teamId: 'team-1',
      requestId: 'req-lock-wc',
      ref: refreshRef,
    })

    expect(slackMessagesSent).toEqual([])
    expect(retryStore.size).toBe(1)
    expect([...retryStore.values()][0]?.ref).toEqual(refreshRef)
  })

  test('sendOrphanClosedCard persists closed ref before Dismissed and queues orphan_closed on WriteConflict so reopen updates Slack', async () => {
    const writeConflictErr = Object.assign(new Error('WriteConflict'), {
      code: 112,
      codeName: 'WriteConflict',
      errorLabels: ['TransientTransactionError'],
    })

    // Part A: Request closes in flight; initial record AND recovery closed-ref persist both hit WriteConflict.
    nextPostTs = '1700.closed-wc-1'
    sharedConversation = {
      sessionId: 'sess-closed-wc',
      userId: 'owner-cwc',
      teamId: 'team-1',
      inputRequests: [
        {
          id: 'req-closed-wc',
          category: 'approval',
          question: 'Deploy closed race?',
          options: ['Deploy', 'Cancel'],
          askedAt: new Date(),
          status: 'open',
          revision: 0,
          slackMessages: [],
        },
      ],
      closedInputRequests: [],
    } as unknown as AgentConversation
    onPostSlackMessage = () => {
      sharedConversation = {
        sessionId: 'sess-closed-wc',
        userId: 'owner-cwc',
        teamId: 'team-1',
        inputRequests: [],
        closedInputRequests: [
          {
            id: 'req-closed-wc',
            question: 'Deploy closed race?',
            outcome: 'withdrawn',
            resolution: { source: 'mexerica', kind: 'dismissed' },
            slackMessages: [],
          },
        ],
      } as unknown as AgentConversation
      failNextConversationWrite = true
      onBeforeClosedAttach = () => {
        throw writeConflictErr
      }
    }

    const resA = await publishDecisionToSlack({
      sessionId: 'sess-closed-wc',
      ownerUserId: 'owner-cwc',
      teamId: 'team-1',
      request: {
        id: 'req-closed-wc',
        category: 'approval',
        question: 'Deploy closed race?',
        options: ['Deploy', 'Cancel'],
        askedAt: new Date(),
        status: 'open',
        revision: 0,
      },
    })

    expect(resA).toBeNull()
    expect(slackMessagesSent).toEqual([])
    expect(sharedConversation.closedInputRequests?.[0]?.slackMessages).toEqual([])
    expect(retryStore.size).toBe(1)
    expect([...retryStore.values()][0]?.kind).toBe('orphan_closed')
    expect([...retryStore.values()][0]?.ref.ts).toBe('1700.closed-wc-1')

    // Part B: Once DB recovers on closed ref persist, recovery records ref BEFORE sending Dismissed,
    // so a subsequent reopen carries ref and refreshes Slack back to open buttons.
    retryStore.clear()
    nextPostTs = '1700.closed-wc-2'
    onPostSlackMessage = () => {
      sharedConversation = {
        sessionId: 'sess-closed-wc',
        userId: 'owner-cwc',
        teamId: 'team-1',
        inputRequests: [],
        closedInputRequests: [
          {
            id: 'req-closed-wc-2',
            question: 'Deploy closed then reopen?',
            outcome: 'withdrawn',
            resolution: { source: 'mexerica', kind: 'dismissed' },
            slackMessages: [],
          },
        ],
      } as unknown as AgentConversation
      failNextConversationWrite = true
    }
    sharedConversation = {
      sessionId: 'sess-closed-wc',
      userId: 'owner-cwc',
      teamId: 'team-1',
      inputRequests: [
        {
          id: 'req-closed-wc-2',
          category: 'approval',
          question: 'Deploy closed then reopen?',
          options: ['Deploy', 'Cancel'],
          askedAt: new Date(),
          status: 'open',
          revision: 0,
          slackMessages: [],
        },
      ],
      closedInputRequests: [],
    } as unknown as AgentConversation

    await publishDecisionToSlack({
      sessionId: 'sess-closed-wc',
      ownerUserId: 'owner-cwc',
      teamId: 'team-1',
      request: {
        id: 'req-closed-wc-2',
        category: 'approval',
        question: 'Deploy closed then reopen?',
        options: ['Deploy', 'Cancel'],
        askedAt: new Date(),
        status: 'open',
        revision: 0,
      },
    })

    expect(slackMessagesSent.map((m) => m.text)).toEqual(['Dismissed in Mexerica'])
    const savedRef = sharedConversation.closedInputRequests?.[0]?.slackMessages?.[0]

    expect(savedRef?.ts).toBe('1700.closed-wc-2')

    await reopenInputRequest('sess-closed-wc', 'owner-cwc', {
      id: 'req-closed-wc-2',
      category: 'approval',
      question: 'Deploy closed then reopen?',
      options: ['Deploy', 'Cancel'],
      askedAt: new Date(),
      status: 'open',
      revision: 1,
    })

    expect(sharedConversation.inputRequests?.[0]?.slackMessages?.[0]?.ts).toBe('1700.closed-wc-2')
    if (!savedRef) throw new Error('expected savedRef to be persisted on closedInputRequests')
    await refreshSingleSlackDecisionCard({
      sessionId: 'sess-closed-wc',
      ownerUserId: 'owner-cwc',
      teamId: 'team-1',
      requestId: 'req-closed-wc-2',
      ref: savedRef,
    })
    expect(slackMessagesSent.at(-1)?.text).toBe('Decision needed: Deploy closed then reopen?')
  })

  test('removeExternalChat serializes with sweep on session lock and never dispatches deleted conversation payload to Slack', async () => {
    const refA: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.ext-del-a',
      threadTs: '1700.0',
      teamId: 'team-1',
    }

    // Part A: Healthy session lock — removeExternalChat blocks until in-flight sweep completes,
    // so conversation is not deleted before Slack send and no payload fires after deletion.
    sharedConversation = {
      sessionId: 'sess-ext-a',
      userId: 'owner-ext',
      teamId: 'team-1',
      external: 'slack',
      inputRequests: [
        {
          id: 'req-ext-a',
          category: 'approval',
          question: 'Sensitive external chat question?',
          options: ['Allow', 'Deny'],
          askedAt: new Date(),
          status: 'open',
          revision: 1,
          slackMessages: [refA],
        },
      ],
      closedInputRequests: [],
    } as unknown as AgentConversation
    await enqueueSlackDecisionReconcileRetry({
      requestId: 'req-ext-a',
      sessionId: 'sess-ext-a',
      ownerUserId: 'owner-ext',
      teamId: 'team-1',
      kind: 'orphan_open',
      ref: refA,
      delayMs: 0,
    })

    let readCount = 0
    let reachedRead!: () => void
    let resumeSweep!: () => void
    const readReached = new Promise<void>((resolve) => {
      reachedRead = resolve
    })
    const sweepGate = new Promise<void>((resolve) => {
      resumeSweep = resolve
    })

    onGetConversation = async () => {
      readCount += 1
      if (readCount === 1) {
        reachedRead()
        await sweepGate
      }
    }

    const sweepPromise = processDueSlackDecisionReconcileRetries(new Date(Date.now() + 1_000))

    await readReached
    let removeDone = false
    const removePromise = removeExternalChat('sess-ext-a').then(() => {
      removeDone = true
    })

    await sleep(40)
    expect(removeDone).toBe(false)
    expect(sharedConversation).not.toBeNull()

    resumeSweep()
    await Promise.all([sweepPromise, removePromise])
    expect(removeDone).toBe(true)
    expect(sharedConversation).toBeNull()
    expect(retryStore.size).toBe(0)

    // Part B: Sweep pauses after final DB read long enough for session lease to expire;
    // removeExternalChat steals sess:<id>, deletes conversation & job; resumed sweep sends ZERO Slack messages.
    slackMessagesSent.length = 0
    retryStore.clear()
    lockStore.clear()
    const refB: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.ext-del-b',
      threadTs: '1700.0',
      teamId: 'team-1',
    }

    sharedConversation = {
      sessionId: 'sess-ext-b',
      userId: 'owner-ext',
      teamId: 'team-1',
      external: 'slack',
      inputRequests: [],
      closedInputRequests: [
        {
          id: 'req-ext-b',
          question: 'Deleted secret question B?',
          outcome: 'withdrawn',
          resolution: { source: 'mexerica', kind: 'dismissed' },
          slackMessages: [refB],
        },
      ],
    } as unknown as AgentConversation
    await enqueueSlackDecisionReconcileRetry({
      requestId: 'req-ext-b',
      sessionId: 'sess-ext-b',
      ownerUserId: 'owner-ext',
      teamId: 'team-1',
      kind: 'orphan_closed',
      ref: refB,
      fallbackResolution: { source: 'mexerica', kind: 'dismissed' },
      delayMs: 0,
    })

    readCount = 0
    let reachedPauseB!: () => void
    let resumeB!: () => void
    const pauseBReached = new Promise<void>((resolve) => {
      reachedPauseB = resolve
    })
    const gateB = new Promise<void>((resolve) => {
      resumeB = resolve
    })

    onGetConversation = async () => {
      readCount += 1
      if (readCount === 1) {
        reachedPauseB()
        await gateB
      }
    }

    const sweepPromiseB = processDueSlackDecisionReconcileRetries(new Date(Date.now() + 1_000))

    await pauseBReached
    // Simulate remote replica takeover of sess:sess-ext-b after GC pause + conversation/job deletion.
    lockStore.set('sess:sess-ext-b', {
      _id: 'sess:sess-ext-b',
      owner: 'remote-remove-external-chat',
      until: new Date(Date.now() + 15_000),
    })
    setSharedConversation(null)
    retryStore.clear()

    resumeB()
    const settledB = await sweepPromiseB

    expect(settledB).toBe(0)
    expect(slackMessagesSent).toEqual([])
    expect(retryStore.size).toBe(0)

    // Part C: removeExternalChat runs before sweep starts -> deletes conversation & jobs;
    // any stale in-flight job drops with zero bot lookups and zero Slack sends.
    onGetConversation = null
    botLookupCount = 0
    setSharedConversation({
      sessionId: 'sess-ext-c',
      userId: 'owner-ext',
      teamId: 'team-1',
      external: 'slack',
      inputRequests: [],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    await enqueueSlackDecisionReconcileRetry({
      requestId: 'req-ext-c',
      sessionId: 'sess-ext-c',
      ownerUserId: 'owner-ext',
      teamId: 'team-1',
      kind: 'orphan_open',
      ref: { ...refB, ts: '1700.ext-del-c' },
      delayMs: 0,
    })
    await removeExternalChat('sess-ext-c')
    expect(sharedConversation).toBeNull()
    expect(retryStore.size).toBe(0)
    await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 1_000))
    expect(botLookupCount).toBe(0)
    expect(slackMessagesSent).toEqual([])
  })

  test('publishDecisionToSlack holds session lock, aborts before postSlackMessage if deleted or lease lost, and forwards AbortSignal', async () => {
    const req = {
      id: 'req-pub-del',
      category: 'approval' as const,
      question: 'Secret external chat decision?',
      options: ['Approve', 'Reject'],
      askedAt: new Date(),
      status: 'open' as const,
      revision: 0,
    }

    // Part A: Healthy session lock — publishDecisionToSlack pauses after slackPublishPending;
    // concurrent removeExternalChat stays blocked until publish finishes; postSlackMessage gets AbortSignal.
    setSharedConversation({
      sessionId: 'sess-pub-a',
      userId: 'owner-pub',
      teamId: 'team-1',
      external: 'slack',
      inputRequests: [{ ...req, slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)

    let markReached!: () => void
    let resumePublish!: () => void
    const reachedMark = new Promise<void>((resolve) => {
      markReached = resolve
    })
    const publishGate = new Promise<void>((resolve) => {
      resumePublish = resolve
    })

    onAfterMarkPublishPending = async () => {
      markReached()
      await publishGate
    }

    const publishPromise = publishDecisionToSlack({
      sessionId: 'sess-pub-a',
      ownerUserId: 'owner-pub',
      teamId: 'team-1',
      request: req,
    })

    await reachedMark
    let removeFinished = false
    const removePromise = removeExternalChat('sess-pub-a').then(() => {
      removeFinished = true
    })

    await sleep(40)
    expect(removeFinished).toBe(false)
    expect(sharedConversation).not.toBeNull()

    resumePublish()
    const [publishedRef] = await Promise.all([publishPromise, removePromise])

    expect(publishedRef?.ts).toBe('1700.posted-1')
    expect(slackPostsSent).toHaveLength(1)
    expect(slackPostsSent[0]?.signal).toBeInstanceOf(AbortSignal)
    expect(removeFinished).toBe(true)
    expect(sharedConversation).toBeNull()

    // Part B: GC pause after slackPublishPending -> session lease stolen & conversation deleted;
    // resuming publishDecisionToSlack returns null with ZERO postSlackMessage calls.
    slackPostsSent.length = 0
    lockStore.clear()
    setSharedConversation({
      sessionId: 'sess-pub-b',
      userId: 'owner-pub',
      teamId: 'team-1',
      external: 'slack',
      inputRequests: [{ ...req, slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    onAfterMarkPublishPending = () => {
      lockStore.set('sess:sess-pub-b', {
        _id: 'sess:sess-pub-b',
        owner: 'remote-delete-owner',
        until: new Date(Date.now() + 15_000),
      })
      setSharedConversation(null)
    }

    const resB = await publishDecisionToSlack({
      sessionId: 'sess-pub-b',
      ownerUserId: 'owner-pub',
      teamId: 'team-1',
      request: req,
    })

    expect(resB).toBeNull()
    expect(slackPostsSent).toEqual([])

    // Part C: Lease stolen right between live DB re-read and postSlackMessage -> verifyLease aborts with ZERO posts.
    lockStore.clear()
    setSharedConversation({
      sessionId: 'sess-pub-c',
      userId: 'owner-pub',
      teamId: 'team-1',
      external: 'slack',
      inputRequests: [{ ...req, slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    onGetConversation = () => {
      lockStore.set('sess:sess-pub-c', {
        _id: 'sess:sess-pub-c',
        owner: 'remote-delete-c',
        until: new Date(Date.now() + 15_000),
      })

      return Promise.resolve()
    }

    const resC = await publishDecisionToSlack({
      sessionId: 'sess-pub-c',
      ownerUserId: 'owner-pub',
      teamId: 'team-1',
      request: req,
    })

    expect(resC).toBeNull()
    expect(slackPostsSent).toEqual([])
  })

  test('lease-lost removeExternalChat aborts with slack_card_lock_lost without deleting conversation or reconcile jobs', async () => {
    const ref: SlackDecisionMessageRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.rm-fence',
      threadTs: '1700.0',
      teamId: 'team-1',
    }

    // Part A: Lease stolen before any delete runs -> zero messages, conversation, or jobs deleted.
    setSharedConversation({
      sessionId: 'sess-rm-a',
      userId: 'owner-rm',
      teamId: 'team-1',
      external: 'slack',
      inputRequests: [],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    await enqueueSlackDecisionReconcileRetry({
      requestId: 'req-rm-a',
      sessionId: 'sess-rm-a',
      ownerUserId: 'owner-rm',
      teamId: 'team-1',
      kind: 'orphan_open',
      ref,
      delayMs: 0,
    })
    onLockRenew = () => {
      lockStore.set('sess:sess-rm-a', {
        _id: 'sess:sess-rm-a',
        owner: 'replica-2-sweep',
        until: new Date(Date.now() + 15_000),
      })

      return Promise.resolve()
    }

    await expect(removeExternalChat('sess-rm-a')).rejects.toMatchObject({
      code: 'slack_card_lock_lost',
    })
    expect(deletedMessageSessions).toEqual([])
    expect(sharedConversation?.sessionId).toBe('sess-rm-a')
    expect(retryStore.size).toBe(1)

    // Part B: Lease stolen during deleteMany -> aborts BEFORE agentConversations().deleteOne and job erasure.
    lockStore.clear()
    deletedMessageSessions.length = 0
    onBeforeMessageDelete = () => {
      lockStore.set('sess:sess-rm-a', {
        _id: 'sess:sess-rm-a',
        owner: 'replica-2-sweep-b',
        until: new Date(Date.now() + 15_000),
      })
    }

    await expect(removeExternalChat('sess-rm-a')).rejects.toMatchObject({
      code: 'slack_card_lock_lost',
    })
    expect(sharedConversation?.sessionId).toBe('sess-rm-a')
    expect(retryStore.size).toBe(1)
  })

  test('publishDecisionToSlack holds session and request locks in canonical order so concurrent closeInputRequestRecord waits or blocks postSlackMessage', async () => {
    const req = {
      id: 'req-pub-close',
      category: 'approval' as const,
      question: 'Approve before close race?',
      options: ['Approve', 'Deny'],
      askedAt: new Date(),
      status: 'open' as const,
      revision: 0,
    }

    // Part A: Pause publishDecisionToSlack between live re-read and verifyLease();
    // closeInputRequestRecord blocks on req:<sessionId>:<requestId> until publish completes, then reconciles card.
    setSharedConversation({
      sessionId: 'sess-pub-close-a',
      userId: 'owner-pc',
      teamId: 'team-1',
      inputRequests: [{ ...req, slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)

    let rereadDone!: () => void
    let resumePublish!: () => void
    const reachedReread = new Promise<void>((resolve) => {
      rereadDone = resolve
    })
    const publishGate = new Promise<void>((resolve) => {
      resumePublish = resolve
    })
    let getCalls = 0

    onGetConversation = async () => {
      getCalls += 1
      if (getCalls === 1) {
        rereadDone()
        await publishGate
      }
    }

    const publishPromise = publishDecisionToSlack({
      sessionId: 'sess-pub-close-a',
      ownerUserId: 'owner-pc',
      teamId: 'team-1',
      request: req,
    })

    await reachedReread
    let closeFinished = false
    const closePromise = closeInputRequestRecord(
      {
        sessionId: 'sess-pub-close-a',
        userId: 'owner-pc',
        'inputRequests.id': 'req-pub-close',
      },
      'req-pub-close',
      'answered',
      undefined,
      undefined,
      { resolution: { source: 'mexerica', kind: 'answered' } },
    ).then((res) => {
      closeFinished = true

      return res
    })

    await sleep(40)
    expect(closeFinished).toBe(false)
    expect(sharedConversation?.closedInputRequests).toEqual([])

    resumePublish()
    const [publishedRef, closedRecord] = await Promise.all([publishPromise, closePromise])

    expect(publishedRef?.ts).toBe('1700.posted-1')
    expect(closeFinished).toBe(true)
    expect(closedRecord?.slackMessages?.[0]?.ts).toBe('1700.posted-1')
    expect(slackPostsSent).toHaveLength(1)
    // Wait for fire-and-forget reconcileSlackDecisionCards triggered by closeInputRequestRecord to settle.
    await sleep(20)
    expect(slackMessagesSent.map((m) => m.text)).toEqual(['✓ Answered in Mexerica'])

    // Part B: Lease on req:<sessionId>:<requestId> expires while paused between live re-read and verifyLease();
    // closeInputRequestRecord steals req lock and closes request -> publish aborts with ZERO postSlackMessage calls.
    slackPostsSent.splice(0)
    retryStore.clear()
    lockStore.clear()
    setSharedConversation({
      sessionId: 'sess-pub-close-b',
      userId: 'owner-pc',
      teamId: 'team-1',
      inputRequests: [{ ...req, slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    onGetConversation = () => {
      lockStore.set('req:sess-pub-close-b:req-pub-close', {
        _id: 'req:sess-pub-close-b:req-pub-close',
        owner: 'remote-closer',
        until: new Date(Date.now() + 15_000),
      })
      setSharedConversation({
        sessionId: 'sess-pub-close-b',
        userId: 'owner-pc',
        teamId: 'team-1',
        inputRequests: [],
        closedInputRequests: [
          {
            id: 'req-pub-close',
            question: req.question,
            outcome: 'withdrawn',
            resolution: { source: 'mexerica', kind: 'dismissed' },
            slackMessages: [],
          },
        ],
      } as unknown as AgentConversation)

      return Promise.resolve()
    }

    const abortedRef = await publishDecisionToSlack({
      sessionId: 'sess-pub-close-b',
      ownerUserId: 'owner-pc',
      teamId: 'team-1',
      request: req,
    })

    expect(abortedRef).toBeNull()
    expect(slackPostsSent).toEqual([])
    expect(retryStore.size).toBe(0)
  })

  test('publishDecisionToSlack recovers ts via conversations.replies correlationId when lease loss aborts HTTP after Slack accepted post', async () => {
    const req = {
      id: 'req-intent-1',
      category: 'approval' as const,
      question: 'Deploy after slow Slack HTTP?',
      options: ['Deploy', 'Cancel'],
      askedAt: new Date(),
      status: 'open' as const,
      revision: 0,
    }

    // Part A: Slack accepts chat.postMessage and assigns ts, but holds HTTP response until lease loss aborts fetch.
    setSharedConversation({
      sessionId: 'sess-intent-a',
      userId: 'owner-intent',
      teamId: 'team-1',
      inputRequests: [{ ...req, slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    onPostSlackMessage = ({ blocks }) => {
      // Slack persisted the message with its real ts and our correlation block_id.
      slackThreadReplies.push({ ts: '1700.accepted-before-abort', blocks })
      // Simulate lease loss aborting the HTTP client before response arrives.
      lockStore.set('sess:sess-intent-a', {
        _id: 'sess:sess-intent-a',
        owner: 'remote-takeover',
        until: new Date(Date.now() + 15_000),
      })
      throw Object.assign(new Error('Aborted'), { name: 'AbortError' })
    }

    const resA = await publishDecisionToSlack({
      sessionId: 'sess-intent-a',
      ownerUserId: 'owner-intent',
      teamId: 'team-1',
      request: req,
    })

    expect(resA).toBeNull()
    expect(slackPostsSent).toHaveLength(1)
    expect(sharedConversation?.inputRequests?.[0]?.slackMessages).toEqual([])
    expect(retryStore.size).toBe(1)
    expect([...retryStore.values()][0]?.kind).toBe('publish_intent')
    expect([...retryStore.values()][0]?.correlationId).toBeTruthy()

    // Release remote takeover so sweep acquires a fresh lease; first sweep hits transient Slack rate_limited -> retries!
    lockStore.clear()
    failNextRepliesError = Object.assign(new Error('rate_limited'), { slackError: 'rate_limited' })
    const settledRateLimited = await processDueSlackDecisionReconcileRetries(
      new Date(Date.now() + 60_000),
    )

    expect(settledRateLimited).toBe(0)
    expect(retryStore.size).toBe(1)
    expect([...retryStore.values()][0]?.attempts).toBe(1)
    expect(slackPostsSent).toHaveLength(1)

    // Next sweep queries conversations.replies, finds ts by correlationId, attaches ref with ZERO duplicate post!
    const settledRecovered = await processDueSlackDecisionReconcileRetries(
      new Date(Date.now() + 120_000),
    )

    expect(settledRecovered).toBe(1)
    expect(slackPostsSent).toHaveLength(1)
    expect(sharedConversation?.inputRequests?.[0]?.slackMessages?.[0]?.ts).toBe(
      '1700.accepted-before-abort',
    )
    expect(retryStore.size).toBe(0)

    // Part B: Slack accepted chat.postMessage before HTTP abort AND request closed before sweep ran ->
    // sweep attaches closed ref and updates Slack to Dismissed without posting a duplicate card.
    slackPostsSent.length = 0
    slackMessagesSent.length = 0
    slackThreadReplies.length = 0
    retryStore.clear()
    lockStore.clear()
    setSharedConversation({
      sessionId: 'sess-intent-b',
      userId: 'owner-intent',
      teamId: 'team-1',
      inputRequests: [{ ...req, id: 'req-intent-b', slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    onPostSlackMessage = ({ blocks }) => {
      slackThreadReplies.push({ ts: '1700.accepted-then-closed', blocks })
      lockStore.set('sess:sess-intent-b', {
        _id: 'sess:sess-intent-b',
        owner: 'remote-takeover-b',
        until: new Date(Date.now() + 15_000),
      })
      throw Object.assign(new Error('Aborted'), { name: 'AbortError' })
    }

    await publishDecisionToSlack({
      sessionId: 'sess-intent-b',
      ownerUserId: 'owner-intent',
      teamId: 'team-1',
      request: { ...req, id: 'req-intent-b' },
    })

    lockStore.clear()
    setSharedConversation({
      sessionId: 'sess-intent-b',
      userId: 'owner-intent',
      teamId: 'team-1',
      inputRequests: [],
      closedInputRequests: [
        {
          id: 'req-intent-b',
          question: req.question,
          outcome: 'withdrawn',
          resolution: { source: 'mexerica', kind: 'dismissed' },
          slackMessages: [],
        },
      ],
    } as unknown as AgentConversation)

    const settledClosed = await processDueSlackDecisionReconcileRetries(
      new Date(Date.now() + 60_000),
    )

    expect(settledClosed).toBe(1)
    expect(slackPostsSent).toHaveLength(1)
    expect(sharedConversation?.closedInputRequests?.[0]?.slackMessages?.[0]?.ts).toBe(
      '1700.accepted-then-closed',
    )
    expect(slackMessagesSent.map((m) => m.text)).toEqual(['Dismissed in Mexerica'])
    expect(retryStore.size).toBe(0)

    // Part C: Uncertain network error where message NEVER reached Slack (absent in replies) ->
    // sweep confirms absence and reposts once with the same correlationId.
    slackPostsSent.length = 0
    slackThreadReplies.length = 0
    retryStore.clear()
    lockStore.clear()
    nextPostTs = '1700.reposted-once'
    setSharedConversation({
      sessionId: 'sess-intent-c',
      userId: 'owner-intent',
      teamId: 'team-1',
      inputRequests: [{ ...req, id: 'req-intent-c', slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    onPostSlackMessage = () => {
      throw Object.assign(new Error('socket reset'), { code: 'ECONNRESET' })
    }

    await publishDecisionToSlack({
      sessionId: 'sess-intent-c',
      ownerUserId: 'owner-intent',
      teamId: 'team-1',
      request: { ...req, id: 'req-intent-c' },
    })

    expect(retryStore.size).toBe(1)
    const firstBlockId = (slackPostsSent[0]?.blocks?.[0] as { block_id?: string } | undefined)
      ?.block_id

    onPostSlackMessage = null
    const settledRepost = await processDueSlackDecisionReconcileRetries(
      new Date(Date.now() + 60_000),
    )

    expect(settledRepost).toBe(1)
    expect(slackPostsSent).toHaveLength(2)
    expect((slackPostsSent[1]?.blocks?.[0] as { block_id?: string } | undefined)?.block_id).toBe(
      firstBlockId,
    )
    expect(sharedConversation?.inputRequests?.[0]?.slackMessages?.[0]?.ts).toBe(
      '1700.reposted-once',
    )
    expect(retryStore.size).toBe(0)
  })

  test('publish_intent paginates conversations.replies via nextCursor, saves publishLookupCursor on rate_limited, and resumes on next sweep without reposting', async () => {
    const req = {
      id: 'req-paginated-1',
      category: 'approval' as const,
      question: 'Ship in busy >200-reply thread?',
      options: ['Ship', 'Hold'],
      askedAt: new Date(),
      status: 'open' as const,
      revision: 0,
    }
    let postedBlocks: unknown[] | undefined

    setSharedConversation({
      sessionId: 'sess-paginated',
      userId: 'owner-paginated',
      teamId: 'team-1',
      inputRequests: [{ ...req, slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    onPostSlackMessage = ({ blocks }) => {
      postedBlocks = blocks
      throw Object.assign(new Error('socket reset'), { code: 'ECONNRESET' })
    }

    const res = await publishDecisionToSlack({
      sessionId: 'sess-paginated',
      ownerUserId: 'owner-paginated',
      teamId: 'team-1',
      request: req,
    })

    expect(res).toBeNull()
    expect(slackPostsSent).toHaveLength(1)
    expect(retryStore.size).toBe(1)

    const cursorsRequested: (string | undefined)[] = []
    let failPage2Once = true

    onFetchThreadReplies = ({ cursor }) => {
      cursorsRequested.push(cursor)
      if (!cursor) {
        // Page 1 (>200 replies): simulates Slack returning hasMore: false alongside nextCursor.
        return Promise.resolve({
          messages: [{ ts: '1700.other-1', blocks: [] }],
          hasMore: false,
          nextCursor: 'cursor-p2',
        })
      }
      if (cursor === 'cursor-p2') {
        if (failPage2Once) {
          failPage2Once = false

          return Promise.reject(
            new AppError(502, 'slack_api_error', 'rate_limited', undefined, {
              cause: { httpStatus: 429, slackError: 'rate_limited' },
            }),
          )
        }

        return Promise.resolve({
          messages: [{ ts: '1700.other-2', blocks: [] }],
          hasMore: true,
          nextCursor: 'cursor-p3',
        })
      }
      if (cursor === 'cursor-p3') {
        return Promise.resolve({
          messages: [{ ts: '1700.found-on-page-3', blocks: postedBlocks }],
          hasMore: false,
        })
      }

      return Promise.resolve({ messages: [], hasMore: false })
    }

    // Sweep 1: fetches page 1 -> advances to cursor-p2 -> rate_limited on page 2 -> saves cursor-p2, zero reposts.
    const sweep1 = await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 60_000))

    expect(sweep1).toBe(0)
    expect(cursorsRequested).toEqual([undefined, 'cursor-p2'])
    expect(slackPostsSent).toHaveLength(1)
    expect(retryStore.size).toBe(1)
    const [savedJob] = [...retryStore.values()]

    expect(savedJob?.kind).toBe('publish_intent')
    expect(savedJob?.publishLookupCursor).toBe('cursor-p2')
    // Advancing the lookup cursor resets attempts so multi-page threads never exhaust MAX_RETRY_ATTEMPTS.
    expect(savedJob?.attempts).toBe(0)

    // Sweep 2: resumes directly at cursor-p2 (does NOT re-fetch page 1!), follows cursor-p3, attaches ref cleanly.
    const sweep2 = await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 120_000))

    expect(sweep2).toBe(1)
    expect(cursorsRequested).toEqual([undefined, 'cursor-p2', 'cursor-p2', 'cursor-p3'])
    expect(slackPostsSent).toHaveLength(1)
    expect(sharedConversation?.inputRequests?.[0]?.slackMessages?.[0]?.ts).toBe(
      '1700.found-on-page-3',
    )
    expect(retryStore.size).toBe(0)
  })

  test('publishDecisionToSlack preserves publish_intent on HTTP 200 truncated JSON and only clears it on structured definitive Slack refusal', async () => {
    const req = {
      id: 'req-truncated-1',
      category: 'approval' as const,
      question: 'Recover after HTTP 200 truncated JSON?',
      options: ['Proceed', 'Cancel'],
      askedAt: new Date(),
      status: 'open' as const,
      revision: 0,
    }

    // Part A: Slack accepted chat.postMessage, then HTTP 200 body truncated before valid JSON finished.
    setSharedConversation({
      sessionId: 'sess-truncated-a',
      userId: 'owner-trunc',
      teamId: 'team-1',
      inputRequests: [{ ...req, slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    onPostSlackMessage = ({ blocks }) => {
      slackThreadReplies.push({ ts: '1700.accepted-truncated-json', blocks })
      throw new AppError(
        502,
        'slack_api_error',
        'Slack chat.postMessage returned an unparseable response',
        undefined,
        { cause: { httpStatus: 200, parseError: new SyntaxError('Unexpected end of JSON input') } },
      )
    }

    const resA = await publishDecisionToSlack({
      sessionId: 'sess-truncated-a',
      ownerUserId: 'owner-trunc',
      teamId: 'team-1',
      request: req,
    })

    expect(resA).toBeNull()
    expect(slackPostsSent).toHaveLength(1)
    // publish_intent MUST be preserved (not deleted!) so the sweep recovers the posted message.
    expect(retryStore.size).toBe(1)
    expect([...retryStore.values()][0]?.kind).toBe('publish_intent')

    onPostSlackMessage = null
    const settled = await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 60_000))

    expect(settled).toBe(1)
    expect(slackPostsSent).toHaveLength(1)
    expect(sharedConversation?.inputRequests?.[0]?.slackMessages?.[0]?.ts).toBe(
      '1700.accepted-truncated-json',
    )
    expect(retryStore.size).toBe(0)

    // Part B: Structured Slack API refusal (ok: false + non-transient slackError) DOES clear publish_intent.
    slackPostsSent.length = 0
    slackThreadReplies.length = 0
    retryStore.clear()
    setSharedConversation({
      sessionId: 'sess-refusal-b',
      userId: 'owner-trunc',
      teamId: 'team-1',
      inputRequests: [{ ...req, id: 'req-refusal-b', slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    onPostSlackMessage = () => {
      throw new AppError(502, 'slack_api_error', 'channel_not_found', undefined, {
        cause: { httpStatus: 200, slackError: 'channel_not_found' },
      })
    }

    const resB = await publishDecisionToSlack({
      sessionId: 'sess-refusal-b',
      ownerUserId: 'owner-trunc',
      teamId: 'team-1',
      request: { ...req, id: 'req-refusal-b' },
    })

    expect(resB).toBeNull()
    expect(slackPostsSent).toHaveLength(1)
    expect(retryStore.size).toBe(0)
  })

  test('publish_intent is preserved when post is found on newer revision and both card lock and orphan_open handoff fail with WriteConflict (112)', async () => {
    const reqV0 = {
      id: 'req-handoff-1',
      category: 'approval' as const,
      question: 'Original v0 question?',
      options: ['Approve v0', 'Cancel'],
      askedAt: new Date(),
      status: 'open' as const,
      revision: 0,
    }
    const foundTs = '1700.found-newer-rev'

    setSharedConversation({
      sessionId: 'sess-handoff',
      userId: 'owner-handoff',
      teamId: 'team-1',
      inputRequests: [{ ...reqV0, slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    onPostSlackMessage = ({ blocks }) => {
      slackThreadReplies.push({ ts: foundTs, blocks })
      throw Object.assign(new Error('socket reset'), { code: 'ECONNRESET' })
    }

    await publishDecisionToSlack({
      sessionId: 'sess-handoff',
      ownerUserId: 'owner-handoff',
      teamId: 'team-1',
      request: reqV0,
    })

    expect(retryStore.size).toBe(1)
    expect([...retryStore.values()][0]?.kind).toBe('publish_intent')

    // Meanwhile MongoDB moved to revision 1, AND both card lock acquisition and orphan_open upsert hit WriteConflict (112).
    setSharedConversation({
      sessionId: 'sess-handoff',
      userId: 'owner-handoff',
      teamId: 'team-1',
      inputRequests: [
        {
          ...reqV0,
          question: 'Updated v1 question?',
          options: ['Approve v1', 'Cancel'],
          revision: 1,
          slackMessages: [],
        },
      ],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    lockAcquireErrorForId = (id) =>
      id === `T1:C1:${foundTs}` ? Object.assign(new Error('WriteConflict'), { code: 112 }) : null
    retryUpdateError = (_filter, update, options) =>
      options?.upsert && (update.$set as { kind?: string } | undefined)?.kind === 'orphan_open'
        ? Object.assign(new Error('WriteConflict'), { code: 112 })
        : null

    // Sweep 1: publish_intent finds ts, tries orphan handoff, both card lock & orphan_open upsert fail ->
    // MUST NOT delete publish_intent!
    const sweep1 = await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 60_000))

    expect(sweep1).toBe(0)
    expect(retryStore.size).toBe(1)
    expect([...retryStore.values()][0]?.kind).toBe('publish_intent')
    expect([...retryStore.values()][0]?.attempts).toBe(1)
    expect(sharedConversation?.inputRequests?.[0]?.slackMessages).toEqual([])
    expect(slackMessagesSent).toEqual([])

    // DB recovers: Sweep 2 persists ref onto revision 1, updates Slack card to v1, and drops publish_intent.
    lockAcquireErrorForId = null
    retryUpdateError = null
    const sweep2 = await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 120_000))

    expect(sweep2).toBe(1)
    expect(retryStore.size).toBe(0)
    expect(slackPostsSent).toHaveLength(1)
    expect(sharedConversation?.inputRequests?.[0]?.slackMessages?.[0]?.ts).toBe(foundTs)
    expect(slackMessagesSent).toHaveLength(1)
    expect(slackMessagesSent[0]?.text).toBe('Decision needed: Updated v1 question?')
    const actionsBlock = (
      slackMessagesSent[0]?.blocks as { type: string; elements?: { value: string }[] }[]
    ).find((block) => block.type === 'actions')

    expect(parseDecisionChoiceValue(actionsBlock?.elements?.[0]?.value ?? '')?.revision).toBe(1)
  })

  test('concurrent sweeps reading the same publish_intent re-read live publishLookupCursor under lock and never regress p9 to p2', async () => {
    const req = {
      id: 'req-concurrent-cursor',
      category: 'approval' as const,
      question: 'Concurrent pagination sweep?',
      options: ['Approve', 'Cancel'],
      askedAt: new Date(),
      status: 'open' as const,
      revision: 0,
    }
    let postedBlocks: unknown[] | undefined

    setSharedConversation({
      sessionId: 'sess-concurrent-cursor',
      userId: 'owner-cc',
      teamId: 'team-1',
      inputRequests: [{ ...req, slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    onPostSlackMessage = ({ blocks }) => {
      postedBlocks = blocks
      throw Object.assign(new Error('socket reset'), { code: 'ECONNRESET' })
    }

    await publishDecisionToSlack({
      sessionId: 'sess-concurrent-cursor',
      ownerUserId: 'owner-cc',
      teamId: 'team-1',
      request: req,
    })

    expect(retryStore.size).toBe(1)
    const [initialJob] = [...retryStore.values()]

    expect(initialJob?.publishLookupCursor).toBeUndefined()

    let releaseSweep1!: () => void
    const sweep1Gate = new Promise<void>((resolve) => {
      releaseSweep1 = resolve
    })
    let markSweep1Entered!: () => void
    const sweep1Entered = new Promise<void>((resolve) => {
      markSweep1Entered = resolve
    })
    const requestedCursors: (string | undefined)[] = []

    onFetchThreadReplies = async ({ cursor }) => {
      requestedCursors.push(cursor)
      if (!cursor) {
        // Hold sweep 1 inside lock so sweep 2 reads the same job snapshot (publishLookupCursor: undefined)
        // before sweep 1 saves p9.
        markSweep1Entered()
        await sweep1Gate

        return { messages: [{ ts: '1700.p1', blocks: [] }], hasMore: true, nextCursor: 'p2' }
      }
      const match = /^p(\d+)$/u.exec(cursor)
      const num = match ? Number(match[1]) : 0

      if (num >= 2 && num <= 8) {
        return {
          messages: [{ ts: `1700.p${String(num)}`, blocks: [] }],
          hasMore: true,
          nextCursor: `p${String(num + 1)}`,
        }
      }
      if (cursor === 'p9') {
        // Sweep 2 resumes directly at p9 (re-read under lock) and finds the card!
        return { messages: [{ ts: '1700.found-p9', blocks: postedBlocks }], hasMore: false }
      }

      return { messages: [], hasMore: false }
    }

    // Start sweep 1 (acquires session+req lock, pauses on page 1).
    const baseSweepMs = Date.now() + 60_000
    const sweep1Promise = processDueSlackDecisionReconcileRetries(new Date(baseSweepMs))

    await sweep1Entered
    // Start sweep 2 while sweep 1 holds lock: sweep 2's find() snapshot has publishLookupCursor === undefined,
    // and its clock is past sweep 1's 1s page-cap delay so it proceeds once sweep 1 releases the lock.
    const sweep2Promise = processDueSlackDecisionReconcileRetries(new Date(baseSweepMs + 2_000))

    await sleep(20)
    releaseSweep1()
    const [settled1, settled2] = await Promise.all([sweep1Promise, sweep2Promise])

    // Sweep 1 hits the 8-page cap and persists publishLookupCursor: 'p9';
    // Sweep 2 enters the lock, re-reads live 'p9' (never re-fetching page 1 or regressing to 'p2'), and settles!
    expect(settled1).toBe(0)
    expect(settled2).toBe(1)
    expect(requestedCursors).toEqual([undefined, 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9'])
    expect(slackPostsSent).toHaveLength(1)
    expect(sharedConversation?.inputRequests?.[0]?.slackMessages?.[0]?.ts).toBe('1700.found-p9')
    expect(retryStore.size).toBe(0)
  })

  test('publish_intent resets cursor on invalid_cursor and preserves intent on HTTP 200 truncated JSON / inconclusive replies', async () => {
    const req = {
      id: 'req-inconclusive-replies',
      category: 'approval' as const,
      question: 'Handle invalid_cursor and truncated replies?',
      options: ['Yes', 'No'],
      askedAt: new Date(),
      status: 'open' as const,
      revision: 0,
    }
    let postedBlocks: unknown[] | undefined

    setSharedConversation({
      sessionId: 'sess-inconclusive',
      userId: 'owner-inc',
      teamId: 'team-1',
      inputRequests: [{ ...req, slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    onPostSlackMessage = ({ blocks }) => {
      postedBlocks = blocks
      throw Object.assign(new Error('socket reset'), { code: 'ECONNRESET' })
    }

    await publishDecisionToSlack({
      sessionId: 'sess-inconclusive',
      ownerUserId: 'owner-inc',
      teamId: 'team-1',
      request: req,
    })

    const [intentJob] = [...retryStore.values()]

    expect(intentJob).toBeDefined()
    // Seed an expired saved cursor on the publish_intent job.
    retryStore.set(intentJob!._id, { ...intentJob!, publishLookupCursor: 'expired-p5' })

    const seenCursors: (string | undefined)[] = []
    let phase: 'invalid_cursor' | 'truncated_json' | 'malformed_ok' | 'recover' = 'invalid_cursor'

    onFetchThreadReplies = ({ cursor }) => {
      seenCursors.push(cursor)
      if (phase === 'invalid_cursor') {
        return Promise.reject(
          new AppError(502, 'slack_api_error', 'invalid_cursor', undefined, {
            cause: { httpStatus: 200, slackError: 'invalid_cursor' },
          }),
        )
      }
      if (phase === 'truncated_json') {
        return Promise.reject(
          new AppError(
            502,
            'slack_api_error',
            'Slack conversations.replies returned an unparseable response',
            undefined,
            {
              cause: {
                httpStatus: 200,
                parseError: new SyntaxError('Unexpected end of JSON input'),
              },
            },
          ),
        )
      }
      if (phase === 'malformed_ok') {
        return Promise.reject(
          new AppError(502, 'slack_api_error', 'Slack conversations.replies failed', undefined, {
            cause: { httpStatus: 200, slackError: undefined },
          }),
        )
      }

      return Promise.resolve({
        messages: [{ ts: '1700.recovered-after-reset', blocks: postedBlocks }],
        hasMore: false,
      })
    }

    // 1) invalid_cursor resets publishLookupCursor to undefined and preserves publish_intent.
    expect(await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 60_000))).toBe(0)
    expect(retryStore.size).toBe(1)
    expect(retryStore.get(intentJob!._id)?.publishLookupCursor).toBeUndefined()

    // 2) HTTP 200 truncated JSON on conversations.replies preserves publish_intent (starts from page 1).
    phase = 'truncated_json'
    expect(await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 120_000))).toBe(0)
    expect(retryStore.size).toBe(1)

    // 3) HTTP 200 non-boolean ok (no slackError) preserves publish_intent.
    phase = 'malformed_ok'
    expect(await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 240_000))).toBe(0)
    expect(retryStore.size).toBe(1)

    // 4) Next sweep recovers cleanly from page 1 with zero duplicate posts.
    phase = 'recover'
    expect(await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 360_000))).toBe(1)
    expect(seenCursors).toEqual(['expired-p5', undefined, undefined, undefined])
    expect(slackPostsSent).toHaveLength(1)
    expect(sharedConversation?.inputRequests?.[0]?.slackMessages?.[0]?.ts).toBe(
      '1700.recovered-after-reset',
    )
    expect(retryStore.size).toBe(0)
  })

  test('HTTP 429 Retry-After >= 60s is honored and 13-page publish_intent advancing 1 page per sweep never exhausts attempts', async () => {
    const req = {
      id: 'req-long-thread-429',
      category: 'approval' as const,
      question: 'Recover across 13 pages with HTTP 429 Retry-After: 60?',
      options: ['Proceed', 'Stop'],
      askedAt: new Date(),
      status: 'open' as const,
      revision: 0,
    }
    let postedBlocks: unknown[] | undefined

    setSharedConversation({
      sessionId: 'sess-long-429',
      userId: 'owner-429',
      teamId: 'team-1',
      inputRequests: [{ ...req, slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    onPostSlackMessage = ({ blocks }) => {
      postedBlocks = blocks
      throw Object.assign(new Error('socket reset'), { code: 'ECONNRESET' })
    }

    await publishDecisionToSlack({
      sessionId: 'sess-long-429',
      ownerUserId: 'owner-429',
      teamId: 'team-1',
      request: req,
    })

    const [intentJob] = [...retryStore.values()]

    expect(intentJob).toBeDefined()

    // Simulate Slack restricted tier: 1 page succeeds per sweep, then the immediate next page hits
    // HTTP 429 with Retry-After: 60s. Card sits on page 13 (> MAX_RETRY_ATTEMPTS = 12).
    let callsThisSweep = 0

    onFetchThreadReplies = ({ cursor }) => {
      callsThisSweep += 1
      if (callsThisSweep > 1) {
        return Promise.reject(
          new AppError(502, 'slack_api_error', 'ratelimited', undefined, {
            cause: { httpStatus: 429, slackError: 'ratelimited', retryAfterMs: 60_000 },
          }),
        )
      }
      const pageNum = cursor ? Number(/^page-(\d+)$/u.exec(cursor)?.[1] ?? '1') : 1

      if (pageNum < 13) {
        return Promise.resolve({
          messages: [{ ts: `1700.filler-${String(pageNum)}`, blocks: [] }],
          hasMore: true,
          nextCursor: `page-${String(pageNum + 1)}`,
        })
      }

      return Promise.resolve({
        messages: [{ ts: '1700.found-page-13', blocks: postedBlocks }],
        hasMore: false,
      })
    }

    let virtualNow = Date.now() + 60_000

    for (let sweep = 1; sweep <= 12; sweep += 1) {
      callsThisSweep = 0
      const beforeCallMs = Date.now()
      const settled = await processDueSlackDecisionReconcileRetries(new Date(virtualNow))
      const jobAfter = retryStore.get(intentJob!._id)

      expect(settled).toBe(0)
      expect(jobAfter).toBeDefined()
      expect(jobAfter?.publishLookupCursor).toBe(`page-${String(sweep + 1)}`)
      // Cursor progress resets attempts to 0 so 12+ sweeps never exhaust MAX_RETRY_ATTEMPTS.
      expect(jobAfter?.attempts).toBe(0)
      // Retry-After: 60s is respected (>= 60_000 ms, never ~2s exponential backoff).
      expect(jobAfter!.nextAttemptAt.getTime() - beforeCallMs).toBeGreaterThanOrEqual(59_500)
      virtualNow = jobAfter!.nextAttemptAt.getTime() + 1_000
    }

    // Sweep 13 reads page-13, finds the card, attaches ref with zero duplicate posts, and clears intent.
    callsThisSweep = 0
    const settledFinal = await processDueSlackDecisionReconcileRetries(new Date(virtualNow))

    expect(settledFinal).toBe(1)
    expect(slackPostsSent).toHaveLength(1)
    expect(sharedConversation?.inputRequests?.[0]?.slackMessages?.[0]?.ts).toBe(
      '1700.found-page-13',
    )
    expect(retryStore.size).toBe(0)
  })

  test('publish_intent never reposts when job or conversation is deleted mid-replies (with or without cursor)', async () => {
    const req = {
      id: 'req-del-mid-lookup',
      category: 'approval' as const,
      question: 'Should not repost after deletion?',
      options: ['Yes', 'No'],
      askedAt: new Date(),
      status: 'open' as const,
      revision: 0,
    }

    // Part A: Saved cursor ('p5') cleared after last empty page, but job was deleted mid-replies -> CAS miss -> stale, 0 reposts.
    setSharedConversation({
      sessionId: 'sess-del-a',
      userId: 'owner-del',
      teamId: 'team-1',
      inputRequests: [{ ...req, slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    onPostSlackMessage = () => {
      throw Object.assign(new Error('socket reset'), { code: 'ECONNRESET' })
    }
    await publishDecisionToSlack({
      sessionId: 'sess-del-a',
      ownerUserId: 'owner-del',
      teamId: 'team-1',
      request: req,
    })
    const [jobA] = [...retryStore.values()]

    retryStore.set(jobA!._id, { ...jobA!, publishLookupCursor: 'p5' })
    onPostSlackMessage = null
    onFetchThreadReplies = () => {
      // Job removed while conversations.replies is in flight.
      retryStore.delete(jobA!._id)

      return Promise.resolve({ messages: [], hasMore: false })
    }
    expect(await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 60_000))).toBe(0)
    expect(slackPostsSent).toHaveLength(1)
    expect(retryStore.size).toBe(0)

    // Part B: Started WITHOUT cursor, and job is deleted while conversations.replies is in flight -> revalidation catches stale, 0 reposts.
    slackPostsSent.length = 0
    retryStore.clear()
    setSharedConversation({
      sessionId: 'sess-del-b',
      userId: 'owner-del',
      teamId: 'team-1',
      inputRequests: [{ ...req, id: 'req-del-b', slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    onPostSlackMessage = () => {
      throw Object.assign(new Error('socket reset'), { code: 'ECONNRESET' })
    }
    await publishDecisionToSlack({
      sessionId: 'sess-del-b',
      ownerUserId: 'owner-del',
      teamId: 'team-1',
      request: { ...req, id: 'req-del-b' },
    })
    const [jobB] = [...retryStore.values()]

    expect(jobB?.publishLookupCursor).toBeUndefined()
    onPostSlackMessage = null
    onFetchThreadReplies = () => {
      retryStore.delete(jobB!._id)

      return Promise.resolve({ messages: [], hasMore: false })
    }
    expect(await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 60_000))).toBe(0)
    expect(slackPostsSent).toHaveLength(1)
    expect(retryStore.size).toBe(0)

    // Part C: Started WITHOUT cursor, and conversation is deleted while conversations.replies is in flight -> 0 reposts.
    slackPostsSent.length = 0
    retryStore.clear()
    setSharedConversation({
      sessionId: 'sess-del-c',
      userId: 'owner-del',
      teamId: 'team-1',
      inputRequests: [{ ...req, id: 'req-del-c', slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    onPostSlackMessage = () => {
      throw Object.assign(new Error('socket reset'), { code: 'ECONNRESET' })
    }
    await publishDecisionToSlack({
      sessionId: 'sess-del-c',
      ownerUserId: 'owner-del',
      teamId: 'team-1',
      request: { ...req, id: 'req-del-c' },
    })
    onPostSlackMessage = null
    onFetchThreadReplies = () => {
      setSharedConversation(null)

      return Promise.resolve({ messages: [], hasMore: false })
    }
    expect(await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 60_000))).toBe(1)
    expect(slackPostsSent).toHaveLength(1)
    expect(retryStore.size).toBe(0)
  })

  test('concurrent sweep defers without calling Slack or shortening Retry-After recorded by first sweep', async () => {
    const req = {
      id: 'req-concurrent-429',
      category: 'approval' as const,
      question: 'Do not shorten Retry-After?',
      options: ['Yes', 'No'],
      askedAt: new Date(),
      status: 'open' as const,
      revision: 0,
    }

    setSharedConversation({
      sessionId: 'sess-concurrent-429',
      userId: 'owner-c429',
      teamId: 'team-1',
      inputRequests: [{ ...req, slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    onPostSlackMessage = () => {
      throw Object.assign(new Error('socket reset'), { code: 'ECONNRESET' })
    }
    await publishDecisionToSlack({
      sessionId: 'sess-concurrent-429',
      ownerUserId: 'owner-c429',
      teamId: 'team-1',
      request: req,
    })

    const [job] = [...retryStore.values()]
    let markSweep1InSlack!: () => void
    const sweep1InSlack = new Promise<void>((resolve) => {
      markSweep1InSlack = resolve
    })
    let releaseSweep1!: () => void
    const sweep1Gate = new Promise<void>((resolve) => {
      releaseSweep1 = resolve
    })
    let repliesCalls = 0

    onFetchThreadReplies = async () => {
      repliesCalls += 1
      if (repliesCalls === 1) {
        markSweep1InSlack()
        await sweep1Gate
        throw new AppError(502, 'slack_api_error', 'ratelimited', undefined, {
          cause: { httpStatus: 429, slackError: 'ratelimited', retryAfterMs: 60_000 },
        })
      }
      // If sweep 2 mistakenly called Slack, this 503 would shorten nextAttemptAt to ~2s.
      throw new AppError(502, 'slack_api_error', 'service_unavailable', undefined, {
        cause: { httpStatus: 503, slackError: 'service_unavailable' },
      })
    }

    const sweepNow = new Date(Date.now() + 60_000)
    const sweep1 = processDueSlackDecisionReconcileRetries(sweepNow)

    await sweep1InSlack
    // Sweep 2 selects the exact same due job before Sweep 1 writes Retry-After: 60.
    const sweep2 = processDueSlackDecisionReconcileRetries(sweepNow)

    await sleep(20)
    releaseSweep1()
    const [res1, res2] = await Promise.all([sweep1, sweep2])

    expect(res1).toBe(0)
    expect(res2).toBe(0)
    // Sweep 2 saw live nextAttemptAt > sweepNow inside lock and deferred with ZERO Slack calls!
    expect(repliesCalls).toBe(1)
    const afterJob = retryStore.get(job!._id)

    expect(afterJob).toBeDefined()
    expect(afterJob?.attempts).toBe(1)
    expect(afterJob!.nextAttemptAt.getTime() - sweepNow.getTime()).toBeGreaterThanOrEqual(59_500)
  })

  test('invalid_cursor on last attempt (attempts: 11) resets cursor via CAS with bounded budget and recovers ts on page 1', async () => {
    const req = {
      id: 'req-last-attempt-cursor',
      category: 'approval' as const,
      question: 'Recover on last attempt after invalid_cursor?',
      options: ['Proceed', 'Cancel'],
      askedAt: new Date(),
      status: 'open' as const,
      revision: 0,
    }
    let postedBlocks: unknown[] | undefined

    setSharedConversation({
      sessionId: 'sess-last-cursor',
      userId: 'owner-lc',
      teamId: 'team-1',
      inputRequests: [{ ...req, slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    onPostSlackMessage = ({ blocks }) => {
      postedBlocks = blocks
      throw Object.assign(new Error('socket reset'), { code: 'ECONNRESET' })
    }
    await publishDecisionToSlack({
      sessionId: 'sess-last-cursor',
      ownerUserId: 'owner-lc',
      teamId: 'team-1',
      request: req,
    })

    const [job] = [...retryStore.values()]

    // Place job on its last normal attempt (11 of 12) with an expired cursor.
    retryStore.set(job!._id, {
      ...job!,
      attempts: 11,
      publishLookupCursor: 'expired-cursor-11',
    })

    const cursorsSeen: (string | undefined)[] = []

    onFetchThreadReplies = ({ cursor }) => {
      cursorsSeen.push(cursor)
      if (cursor === 'expired-cursor-11') {
        return Promise.reject(
          new AppError(502, 'slack_api_error', 'invalid_cursor', undefined, {
            cause: { httpStatus: 200, slackError: 'invalid_cursor' },
          }),
        )
      }

      return Promise.resolve({
        messages: [{ ts: '1700.recovered-page-1-last-try', blocks: postedBlocks }],
        hasMore: false,
      })
    }

    // Sweep 1 (attempts: 11): invalid_cursor clears cursor via CAS, increments cursorResetCount: 1, keeps job alive!
    const sweep1Now = new Date(Date.now() + 60_000)

    expect(await processDueSlackDecisionReconcileRetries(sweep1Now)).toBe(0)
    const afterReset = retryStore.get(job!._id)

    expect(afterReset).toBeDefined()
    expect(afterReset?.publishLookupCursor).toBeUndefined()
    expect(afterReset?.cursorResetCount).toBe(1)
    expect(afterReset?.attempts).toBe(11)

    // Sweep 2: restarts from page 1 (cursor: undefined), finds ts, attaches ref, deletes publish_intent!
    expect(
      await processDueSlackDecisionReconcileRetries(
        new Date(afterReset!.nextAttemptAt.getTime() + 1_000),
      ),
    ).toBe(1)
    expect(cursorsSeen).toEqual(['expired-cursor-11', undefined])
    expect(slackPostsSent).toHaveLength(1)
    expect(sharedConversation?.inputRequests?.[0]?.slackMessages?.[0]?.ts).toBe(
      '1700.recovered-page-1-last-try',
    )
    expect(retryStore.size).toBe(0)

    // Part B: Bounded cursorResetCount prevents infinite loops when Slack always returns invalid_cursor.
    slackPostsSent.length = 0
    retryStore.clear()
    setSharedConversation({
      sessionId: 'sess-cursor-cap',
      userId: 'owner-lc',
      teamId: 'team-1',
      inputRequests: [{ ...req, id: 'req-cursor-cap', slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    onPostSlackMessage = () => {
      throw Object.assign(new Error('socket reset'), { code: 'ECONNRESET' })
    }
    await publishDecisionToSlack({
      sessionId: 'sess-cursor-cap',
      ownerUserId: 'owner-lc',
      teamId: 'team-1',
      request: { ...req, id: 'req-cursor-cap' },
    })
    const [capJob] = [...retryStore.values()]

    // Already used all 2 cursor resets and sitting at attempts: 11 -> next invalid_cursor exhausts and drops.
    retryStore.set(capJob!._id, {
      ...capJob!,
      attempts: 11,
      cursorResetCount: 2,
      publishLookupCursor: 'bad-cursor-forever',
    })
    onFetchThreadReplies = () =>
      Promise.reject(
        new AppError(502, 'slack_api_error', 'invalid_cursor', undefined, {
          cause: { httpStatus: 200, slackError: 'invalid_cursor' },
        }),
      )
    expect(await processDueSlackDecisionReconcileRetries(new Date(Date.now() + 60_000))).toBe(0)
    expect(retryStore.size).toBe(0)
  })

  test('HTTP 429 with ok:false error:too_many_requests and Retry-After:90 prevails over definitive refusal and preserves publish_intent', async () => {
    const req = {
      id: 'req-429-too-many',
      category: 'approval' as const,
      question: 'Handle HTTP 429 too_many_requests?',
      options: ['Proceed', 'Cancel'],
      askedAt: new Date(),
      status: 'open' as const,
      revision: 0,
    }
    let postedBlocks: unknown[] | undefined

    setSharedConversation({
      sessionId: 'sess-429-tmr',
      userId: 'owner-tmr',
      teamId: 'team-1',
      inputRequests: [{ ...req, slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)

    // 1) Initial chat.postMessage fails with HTTP 429 + slackError: 'too_many_requests' + Retry-After: 90.
    // Must NOT treat as definitive refusal -> publish_intent MUST be preserved.
    onPostSlackMessage = ({ blocks }) => {
      postedBlocks = blocks
      throw new AppError(502, 'slack_api_error', 'too_many_requests', undefined, {
        cause: { httpStatus: 429, slackError: 'too_many_requests', retryAfterMs: 90_000 },
      })
    }
    const pubRes = await publishDecisionToSlack({
      sessionId: 'sess-429-tmr',
      ownerUserId: 'owner-tmr',
      teamId: 'team-1',
      request: req,
    })

    expect(pubRes).toBeNull()
    expect(retryStore.size).toBe(1)
    const [job] = [...retryStore.values()]

    // 2) Sweep lookup hits HTTP 429 + slackError: 'too_many_requests' (or any custom body error) + Retry-After: 90 ->
    // HTTP 429 prevails, preserves publish_intent, and schedules nextAttemptAt >= 90s!
    let failOnce = true

    onFetchThreadReplies = () => {
      if (failOnce) {
        failOnce = false

        return Promise.reject(
          new AppError(502, 'slack_api_error', 'custom_edge_rate_limit', undefined, {
            cause: { httpStatus: 429, slackError: 'custom_edge_rate_limit', retryAfterMs: 90_000 },
          }),
        )
      }

      return Promise.resolve({
        messages: [{ ts: '1700.recovered-after-429-90s', blocks: postedBlocks }],
        hasMore: false,
      })
    }

    // Advance past the initial 90s Retry-After recorded by publishDecisionToSlack.
    const sweepNow = new Date(job!.nextAttemptAt.getTime() + 1_000)

    expect(await processDueSlackDecisionReconcileRetries(sweepNow)).toBe(0)
    const rescheduled = retryStore.get(job!._id)

    expect(rescheduled).toBeDefined()
    expect(rescheduled?.kind).toBe('publish_intent')
    expect(rescheduled!.nextAttemptAt.getTime() - sweepNow.getTime()).toBeGreaterThanOrEqual(89_500)

    // 3) Sweep after 90s recovers ts with zero duplicate posts.
    expect(
      await processDueSlackDecisionReconcileRetries(
        new Date(rescheduled!.nextAttemptAt.getTime() + 1_000),
      ),
    ).toBe(1)
    expect(slackPostsSent).toHaveLength(1)
    expect(sharedConversation?.inputRequests?.[0]?.slackMessages?.[0]?.ts).toBe(
      '1700.recovered-after-429-90s',
    )
    expect(retryStore.size).toBe(0)
  })

  test('approval-data eraseTeam/eraseAccount serializes on sess:<sessionId> with publish_intent during verifyLease()', async () => {
    const entry = APPROVAL_DATA.find(
      (item) => item.collection === 'mexerica_slack_decision_reconcile_jobs',
    )
    const req = {
      id: 'req-erase-lock',
      category: 'approval' as const,
      question: 'Serialize team/account erasure with publish?',
      options: ['Approve', 'Cancel'],
      askedAt: new Date(),
      status: 'open' as const,
      revision: 0,
    }

    setSharedConversation({
      sessionId: 'sess-erase-lock',
      userId: 'owner-el',
      teamId: 'team-1',
      inputRequests: [{ ...req, slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    onPostSlackMessage = () => {
      throw Object.assign(new Error('socket reset'), { code: 'ECONNRESET' })
    }
    await publishDecisionToSlack({
      sessionId: 'sess-erase-lock',
      ownerUserId: 'owner-el',
      teamId: 'team-1',
      request: req,
    })

    expect(retryStore.size).toBe(1)
    const events: string[] = []
    let markAtVerifyLease!: () => void
    const atVerifyLease = new Promise<void>((resolve) => {
      markAtVerifyLease = resolve
    })
    let releaseVerifyLease!: () => void
    const verifyLeaseGate = new Promise<void>((resolve) => {
      releaseVerifyLease = resolve
    })

    // Pause sweep inside sess:sess-erase-lock right before repostMissingOpenCard's verifyLease().
    onFetchThreadReplies = async () => {
      events.push('sweep:replies')
      markAtVerifyLease()
      await verifyLeaseGate

      return { messages: [], hasMore: false }
    }
    onPostSlackMessage = () => {
      events.push('sweep:post')
    }

    const sweepPromise = processDueSlackDecisionReconcileRetries(new Date(Date.now() + 60_000))

    await atVerifyLease
    // Start eraseTeam while sweep holds sess:sess-erase-lock: eraseTeam MUST wait for the session lock!
    const erasePromise = entry!.eraseTeam!('team-1').then(() => {
      events.push('erase:done')
    })

    await sleep(30)
    // Erasure has NOT deleted the job while sweep still holds sess:sess-erase-lock.
    expect(retryStore.size).toBe(1)
    expect(events).toEqual(['sweep:replies'])

    releaseVerifyLease()
    await Promise.all([sweepPromise, erasePromise])
    // Sweep finished cleanly BEFORE eraseTeam acquired sess:sess-erase-lock and completed.
    expect(events).toEqual(['sweep:replies', 'sweep:post', 'erase:done'])
    expect(retryStore.size).toBe(0)
  })

  test('replica B hitting WriteConflict (112) on lock acquisition at attempts:11 defers without deleting replica A job', async () => {
    const req = {
      id: 'req-lock-fail-11',
      category: 'approval' as const,
      question: 'Do not drop job on lock acquisition failure?',
      options: ['Proceed', 'Stop'],
      askedAt: new Date(),
      status: 'open' as const,
      revision: 0,
    }
    let postedBlocks: unknown[] | undefined

    setSharedConversation({
      sessionId: 'sess-lock-11',
      userId: 'owner-l11',
      teamId: 'team-1',
      inputRequests: [{ ...req, slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    onPostSlackMessage = ({ blocks }) => {
      postedBlocks = blocks
      throw Object.assign(new Error('socket reset'), { code: 'ECONNRESET' })
    }
    await publishDecisionToSlack({
      sessionId: 'sess-lock-11',
      ownerUserId: 'owner-l11',
      teamId: 'team-1',
      request: req,
    })

    const [job] = [...retryStore.values()]

    retryStore.set(job!._id, {
      ...job!,
      attempts: 11,
      publishLookupCursor: 'expired-p5',
    })

    // Simulate Replica A (remote host) holding the distributed session lock while Replica B hits WriteConflict (112).
    lockStore.set('sess:sess-lock-11', {
      _id: 'sess:sess-lock-11',
      owner: 'replica-a-remote',
      until: new Date(Date.now() + 15_000),
    })
    onFetchThreadReplies = ({ cursor }) => {
      if (cursor === 'expired-p5') {
        return Promise.reject(
          new AppError(502, 'slack_api_error', 'invalid_cursor', undefined, {
            cause: { httpStatus: 200, slackError: 'invalid_cursor' },
          }),
        )
      }

      return Promise.resolve({
        messages: [{ ts: '1700.replica-a-recovered', blocks: postedBlocks }],
        hasMore: false,
      })
    }

    const sweepNow = new Date(Date.now() + 60_000)

    // Replica B attempts the same attempts:11 job and hits WriteConflict (112) acquiring sess:sess-lock-11.
    lockAcquireErrorForId = (id) =>
      id === 'sess:sess-lock-11' ? Object.assign(new Error('WriteConflict'), { code: 112 }) : null
    const replicaBResult = await processDueSlackDecisionReconcileRetries(sweepNow)

    lockAcquireErrorForId = null
    // Replica B MUST NOT delete the job or burn attempts when it never held the lock!
    expect(replicaBResult).toBe(0)
    const jobAfterB = retryStore.get(job!._id)

    expect(jobAfterB).toBeDefined()
    expect(jobAfterB?.attempts).toBe(11)
    expect(jobAfterB?.publishLookupCursor).toBe('expired-p5')

    // Now Replica A acquires lock, hits invalid_cursor, and resets cursor cleanly via CAS.
    lockStore.delete('sess:sess-lock-11')
    expect(
      await processDueSlackDecisionReconcileRetries(
        new Date(jobAfterB!.nextAttemptAt.getTime() + 1_000),
      ),
    ).toBe(0)
    const jobAfterA = retryStore.get(job!._id)

    expect(jobAfterA).toBeDefined()
    expect(jobAfterA?.publishLookupCursor).toBeUndefined()
    expect(jobAfterA?.cursorResetCount).toBe(1)

    // Next sweep recovers ts on page 1 with zero duplicate posts!
    expect(
      await processDueSlackDecisionReconcileRetries(
        new Date(jobAfterA!.nextAttemptAt.getTime() + 1_000),
      ),
    ).toBe(1)
    expect(sharedConversation?.inputRequests?.[0]?.slackMessages?.[0]?.ts).toBe(
      '1700.replica-a-recovered',
    )
    expect(retryStore.size).toBe(0)
  })

  test('alternating page advances and invalid_cursor terminates immediately once cursorResetCount reaches MAX_CURSOR_RESETS', async () => {
    const req = {
      id: 'req-alternating-reset',
      category: 'approval' as const,
      question: 'Cap alternating page-advance + invalid_cursor loops?',
      options: ['Yes', 'No'],
      askedAt: new Date(),
      status: 'open' as const,
      revision: 0,
    }

    setSharedConversation({
      sessionId: 'sess-alt-reset',
      userId: 'owner-ar',
      teamId: 'team-1',
      inputRequests: [{ ...req, slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    onPostSlackMessage = () => {
      throw Object.assign(new Error('socket reset'), { code: 'ECONNRESET' })
    }
    await publishDecisionToSlack({
      sessionId: 'sess-alt-reset',
      ownerUserId: 'owner-ar',
      teamId: 'team-1',
      request: req,
    })

    const [job] = [...retryStore.values()]
    let sweepStep = 0

    // Pattern per 2 sweeps: sweep 2k-1 advances page 1 -> p2 (resets attempts to 0!),
    // sweep 2k hits invalid_cursor on p2. After 2 resets (cursorResetCount === 2),
    // the 3rd invalid_cursor MUST terminate immediately even though attempts === 0!
    onFetchThreadReplies = ({ cursor }) => {
      if (!cursor) {
        return Promise.resolve({
          messages: [{ ts: '1700.filler', blocks: [] }],
          hasMore: true,
          nextCursor: 'p2',
        })
      }
      if (sweepStep % 2 === 1) {
        return Promise.reject(
          new AppError(502, 'slack_api_error', 'ratelimited', undefined, {
            cause: { httpStatus: 429, slackError: 'ratelimited', retryAfterMs: 1_000 },
          }),
        )
      }

      return Promise.reject(
        new AppError(502, 'slack_api_error', 'invalid_cursor', undefined, {
          cause: { httpStatus: 200, slackError: 'invalid_cursor' },
        }),
      )
    }

    let nowMs = Date.now() + 60_000

    for (let i = 1; i <= 6; i += 1) {
      sweepStep = i
      await processDueSlackDecisionReconcileRetries(new Date(nowMs))
      const live = retryStore.get(job!._id)

      if (i < 6) {
        expect(live).toBeDefined()
        nowMs = live!.nextAttemptAt.getTime() + 1_000
      } else {
        // 3rd invalid_cursor (with cursorResetCount already at MAX_CURSOR_RESETS = 2 and attempts === 0) drops job immediately!
        expect(live).toBeUndefined()
      }
    }
    expect(retryStore.size).toBe(0)
  })

  test('HTTP 429 with invalid_cursor preserves publishLookupCursor p9, cursorResetCount, and Retry-After', async () => {
    const req = {
      id: 'req-429-invalid-cursor',
      category: 'approval' as const,
      question: 'Preserve cursor p9 on HTTP 429 invalid_cursor?',
      options: ['Proceed', 'Cancel'],
      askedAt: new Date(),
      status: 'open' as const,
      revision: 0,
    }
    let postedBlocks: unknown[] | undefined

    setSharedConversation({
      sessionId: 'sess-429-ic',
      userId: 'owner-429-ic',
      teamId: 'team-1',
      inputRequests: [{ ...req, slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)
    onPostSlackMessage = ({ blocks }) => {
      postedBlocks = blocks
      throw Object.assign(new Error('socket reset'), { code: 'ECONNRESET' })
    }
    await publishDecisionToSlack({
      sessionId: 'sess-429-ic',
      ownerUserId: 'owner-429-ic',
      teamId: 'team-1',
      request: req,
    })

    const [job] = [...retryStore.values()]

    retryStore.set(job!._id, { ...job!, publishLookupCursor: 'p9' })

    const cursorsRequested: (string | undefined)[] = []
    let hit429Once = true

    onFetchThreadReplies = ({ cursor }) => {
      cursorsRequested.push(cursor)
      if (hit429Once) {
        hit429Once = false

        return Promise.reject(
          new AppError(502, 'slack_api_error', 'invalid_cursor', undefined, {
            cause: { httpStatus: 429, slackError: 'invalid_cursor', retryAfterMs: 60_000 },
          }),
        )
      }

      return Promise.resolve({
        messages: [{ ts: '1700.found-after-429-p9', blocks: postedBlocks }],
        hasMore: false,
      })
    }

    // Advance past the initial 90s Retry-After recorded by publishDecisionToSlack.
    const sweepNow = new Date(job!.nextAttemptAt.getTime() + 1_000)

    expect(await processDueSlackDecisionReconcileRetries(sweepNow)).toBe(0)
    const after429 = retryStore.get(job!._id)

    expect(after429).toBeDefined()
    expect(after429?.publishLookupCursor).toBe('p9')
    expect(after429?.cursorResetCount).toBeUndefined()
    expect(after429!.nextAttemptAt.getTime() - sweepNow.getTime()).toBeGreaterThanOrEqual(59_500)

    // Next sweep resumes directly at p9 and recovers ts without repeating pages 1..8!
    expect(
      await processDueSlackDecisionReconcileRetries(
        new Date(after429!.nextAttemptAt.getTime() + 1_000),
      ),
    ).toBe(1)
    expect(cursorsRequested).toEqual(['p9', 'p9'])
    expect(sharedConversation?.inputRequests?.[0]?.slackMessages?.[0]?.ts).toBe(
      '1700.found-after-429-p9',
    )
    expect(retryStore.size).toBe(0)
  })

  test('Retry-After:90 is preserved on initial chat.postMessage failure and WriteConflict (112) on CAS schedule write retries inside lock', async () => {
    const req = {
      id: 'req-init-429-cas-wc',
      category: 'approval' as const,
      question: 'Preserve Retry-After on initial post and CAS WriteConflict?',
      options: ['Proceed', 'Cancel'],
      askedAt: new Date(),
      status: 'open' as const,
      revision: 0,
    }

    setSharedConversation({
      sessionId: 'sess-init-429',
      userId: 'owner-i429',
      teamId: 'team-1',
      inputRequests: [{ ...req, slackMessages: [] }],
      closedInputRequests: [],
    } as unknown as AgentConversation)

    // Part A: Initial chat.postMessage fails with HTTP 429 Retry-After: 90 -> publish_intent nextAttemptAt >= now + 90s!
    const beforePublishMs = Date.now()

    onPostSlackMessage = () => {
      throw new AppError(502, 'slack_api_error', 'ratelimited', undefined, {
        cause: { httpStatus: 429, slackError: 'ratelimited', retryAfterMs: 90_000 },
      })
    }
    const res = await publishDecisionToSlack({
      sessionId: 'sess-init-429',
      ownerUserId: 'owner-i429',
      teamId: 'team-1',
      request: req,
    })

    expect(res).toBeNull()
    expect(retryStore.size).toBe(1)
    const [job] = [...retryStore.values()]

    expect(job!.nextAttemptAt.getTime() - beforePublishMs).toBeGreaterThanOrEqual(89_500)

    // Part B: Sweep lookup hits HTTP 429 Retry-After: 60 AND the first CAS schedule updateOne throws WriteConflict (112) ->
    // persistRetrySchedule retries inside the lock and still persists nextAttemptAt >= sweepNow + 60s!
    onFetchThreadReplies = () =>
      Promise.reject(
        new AppError(502, 'slack_api_error', 'ratelimited', undefined, {
          cause: { httpStatus: 429, slackError: 'ratelimited', retryAfterMs: 60_000 },
        }),
      )
    let failScheduleWriteOnce = true

    retryUpdateError = (_filter, update, options) => {
      if (
        !options?.upsert &&
        (update.$set as { nextAttemptAt?: Date } | undefined)?.nextAttemptAt
      ) {
        if (failScheduleWriteOnce) {
          failScheduleWriteOnce = false

          return Object.assign(new Error('WriteConflict'), { code: 112 })
        }
      }

      return null
    }

    const sweepNow = new Date(job!.nextAttemptAt.getTime() + 1_000)

    expect(await processDueSlackDecisionReconcileRetries(sweepNow)).toBe(0)
    expect(failScheduleWriteOnce).toBe(false)
    const afterRetry = retryStore.get(job!._id)

    expect(afterRetry).toBeDefined()
    expect(afterRetry?.attempts).toBe(1)
    expect(afterRetry!.nextAttemptAt.getTime() - sweepNow.getTime()).toBeGreaterThanOrEqual(59_500)
  })
})
