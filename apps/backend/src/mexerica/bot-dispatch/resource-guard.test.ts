import { beforeEach, describe, expect, test } from 'bun:test'
import { MongoServerError, ObjectId } from 'mongodb'

import { renderAttributedMessage } from '@/lib/agent/message-metadata'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useByosGithub } from '@/lib/test/doubles/byos-github'
import { useConversationTurn } from '@/lib/test/doubles/conversation-turn'
import { useDb } from '@/lib/test/doubles/db'
import { useGithubHttp } from '@/lib/test/doubles/github-http'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useModels } from '@/lib/test/doubles/models'
import { useThreadQueue } from '@/lib/test/doubles/thread-queue'

import {
  enqueueVerifiedJobOnQueue,
  inspectQueuedJobOnQueue,
  isPositiveExecutionResult,
  jobInstanceFingerprint,
  QueuedJobProducerConflictError,
  resolveJobProducer,
} from './bullmq-job-guard'
import {
  buildSessionDeliveryKey,
  claimSessionDelivery,
  findAcceptedDelivery,
  findAdmittedDeliveryForBot,
  reconcileFailedDurableEnqueue,
  reconcileWorkerSessionDelivery,
  SESSION_DELIVERY_LEASE_MS,
} from './idempotency'
import {
  authorizeGithubResourceWake,
  canonicalGithubDeliveryMessageId,
  enqueueGuardedResourceTurn,
  revalidateResourceTurnActor,
} from './resource-guard'
import { dispatchTurnToBot } from './session'
import { executeBotDispatchTurn } from './turn-executor'

import type { BullJobLike, BullQueueLike, ExpectedStaleJobMatch } from './bullmq-job-guard'
import type { AgentConversation } from '@/lib/agent/db'
import type { ResourceTurn } from '@/lib/agent/resource-webhook'
import type { SessionResource } from '@/lib/agent/session-resources'
import type { BotDispatchTurnJob } from '@/lib/agent/thread-queue'

const TEAM_OID = new ObjectId('65f000000000000000000055')
const TEAM_ID = TEAM_OID.toHexString()
const OWNER_ID = 'owner-1'
const OTHER_ID = 'teammate-2'

const conversations = new Map<string, AgentConversation>()
const deliveries = new Map<string, Record<string, unknown>>()
const activeMembers = new Set<string>()
let linkedGithubActorId: string | null = OWNER_ID
let bindingAllowList: string[] | undefined
let githubRepoPermission: { status: number; permission?: string } = {
  status: 200,
  permission: 'write',
}
let turnBlocker: (() => Promise<void>) | null = null
const executedTurns: {
  messageId: string
  renderedText: string
  metadata: unknown
}[] = []
const startedDirectTurns: { sessionId: string; messageId: string }[] = []
const queuedTurns: ResourceTurn[] = []

const RESOURCE: SessionResource = {
  id: 'res-1',
  key: 'github/77/900/56',
  provider: 'github',
  integrationId: '77',
  resourceId: '900/56',
  repository: 'acme/app',
  number: 56,
  title: 'PR #56',
  state: 'open',
  url: 'https://github.com/acme/app/pull/56',
  linkedAt: '2026-12-17T00:00:00Z',
}

function dupKeyError(): MongoServerError {
  return new MongoServerError({ message: 'E11000 duplicate key error', code: 11000 })
}

function matchesFilter(doc: Record<string, unknown>, filter: Record<string, unknown>): boolean {
  if (filter.status) {
    if (typeof filter.status === 'string' && doc.status !== filter.status) return false
    if (typeof filter.status === 'object') {
      const st = filter.status as { $ne?: string; $in?: string[] }

      if (st.$ne && doc.status === st.$ne) return false
      if (st.$in && !st.$in.includes(String(doc.status))) return false
    }
  }
  if (filter.admittedBy && doc.admittedBy !== filter.admittedBy) return false
  if (filter.jobId && doc.jobId !== filter.jobId) return false
  if (filter.leaseToken && doc.leaseToken !== filter.leaseToken) return false
  if (filter.leaseExpiresAt) {
    const lte = (filter.leaseExpiresAt as { $lte: Date }).$lte
    const exp = doc.leaseExpiresAt as Date | undefined

    if (!exp || exp.getTime() > lte.getTime()) return false
  }

  return true
}

useIdentity({
  getTeamMembership: (userId: string) =>
    Promise.resolve(activeMembers.has(userId) ? ({ role: 'MEMBER' } as never) : null),
})
useByosGithub({
  getInstallationToken: () =>
    Promise.resolve({ token: 'ghs_test', expiresAt: new Date(Date.now() + 3600_000) }),
})
useGithubHttp({
  githubFetch: (url: string) => {
    if (url.includes('/collaborators/')) {
      return Promise.resolve(
        Response.json(
          { permission: githubRepoPermission.permission },
          { status: githubRepoPermission.status },
        ),
      )
    }

    return Promise.resolve(Response.json([], { status: 200 }))
  },
})
useModels({
  teamByosBindings: () => ({
    findOne: () =>
      Promise.resolve({
        _id: TEAM_OID,
        githubInstallations: [
          {
            installationId: 77,
            ...(bindingAllowList ? { access: { memberAllowList: bindingAllowList } } : {}),
          },
        ],
      }),
  }),
})
function toAsyncIterator<T>(items: readonly T[]) {
  let idx = 0

  return {
    next: () =>
      Promise.resolve(
        idx < items.length
          ? { value: items[idx++]!, done: false as const }
          : { value: undefined, done: true as const },
      ),
  }
}

useAgentDb({
  getConversationBySessionId: (sessionId: string) =>
    Promise.resolve(conversations.get(sessionId) ?? null),
  resourceLinks: () => ({
    find: () => ({
      [Symbol.asyncIterator]: () => toAsyncIterator([]),
    }),
  }),
  agentConversations: () => ({
    findOne: (filter: { sessionId?: string }) =>
      Promise.resolve(filter.sessionId ? (conversations.get(filter.sessionId) ?? null) : null),
    find: (filter: { 'linkedResources.key'?: string }) => {
      const matched = [...conversations.values()].filter(
        (conv) =>
          !filter['linkedResources.key'] ||
          conv.linkedResources?.some((r) => r.key === filter['linkedResources.key']),
      )

      return {
        [Symbol.asyncIterator]: () => toAsyncIterator(matched),
      }
    },
  }),
})
useThreadQueue({
  enqueueResourceTurn: (data: ResourceTurn) => {
    queuedTurns.push(data)

    return Promise.resolve()
  },
})
function makePersonalCredentialsCollection() {
  return {
    find: () => ({
      limit: () => ({
        toArray: () =>
          Promise.resolve(linkedGithubActorId ? [{ userId: linkedGithubActorId }] : []),
      }),
    }),
  }
}

function findMatchingDeliveries(filter: Record<string, unknown>): Record<string, unknown>[] {
  const neId = (filter._id as { $ne?: string } | undefined)?.$ne

  return [...deliveries.values()]
    .filter((doc) => {
      if (filter.provider && doc.provider !== filter.provider) return false
      if (filter.deliveryId && doc.deliveryId !== filter.deliveryId) return false
      if (filter.resourceKey && doc.resourceKey !== filter.resourceKey) return false
      if (filter.botId && doc.botId !== filter.botId) return false
      if (filter.sessionId && typeof doc.sessionId !== 'string') return false
      if (neId && doc._id === neId) return false

      return matchesFilter(doc, filter)
    })
    .map((doc) => ({ ...doc }))
}

function makeFindDeliveriesCursor(filter: Record<string, unknown>) {
  return {
    limit: () => ({ toArray: () => Promise.resolve(findMatchingDeliveries(filter)) }),
  }
}

const failedResourceInspect = () =>
  Promise.resolve({
    kind: 'failed' as const,
    source: 'resource_webhook' as const,
    state: 'failed' as const,
  })

const unknownResourceInspect = () =>
  Promise.resolve({
    kind: 'inconclusive' as const,
    source: 'resource_webhook' as const,
    state: 'unknown',
  })

useDb({
  db: () => ({
    collection: (name: string) => {
      if (name === 'personal_credentials') return makePersonalCredentialsCollection()
      if (name === 'mexerica_bot_dispatch_deliveries') {
        return {
          find: makeFindDeliveriesCursor,
          insertOne: (doc: Record<string, unknown> & { _id: string }) => {
            if (deliveries.has(doc._id)) return Promise.reject(dupKeyError())
            deliveries.set(doc._id, { ...doc })

            return Promise.resolve({ insertedId: doc._id })
          },
          findOne: (filter: Record<string, unknown>) => {
            if (typeof filter._id === 'string') {
              const doc = deliveries.get(filter._id)

              if (!doc || !matchesFilter(doc, filter)) return Promise.resolve(null)

              return Promise.resolve({ ...doc })
            }
            for (const doc of deliveries.values()) {
              if (
                doc.provider === filter.provider &&
                doc.deliveryId === filter.deliveryId &&
                doc.sessionId === filter.sessionId &&
                matchesFilter(doc, filter)
              ) {
                return Promise.resolve({ ...doc })
              }
            }

            return Promise.resolve(null)
          },
          findOneAndUpdate: (
            filter: Record<string, unknown> & { _id: string },
            update: { $set?: Record<string, unknown>; $unset?: Record<string, unknown> },
          ) => {
            const doc = deliveries.get(filter._id)

            if (!doc || !matchesFilter(doc, filter)) return Promise.resolve(null)
            if (update.$set) Object.assign(doc, update.$set)
            if (update.$unset) {
              for (const k of Object.keys(update.$unset)) Reflect.deleteProperty(doc, k)
            }

            return Promise.resolve({ ...doc })
          },
          updateOne: (
            filter: Record<string, unknown> & { _id: string },
            update: {
              $setOnInsert?: Record<string, unknown>
              $set?: Record<string, unknown>
              $unset?: Record<string, unknown>
            },
            opts?: { upsert?: boolean },
          ) => {
            const doc = deliveries.get(filter._id)

            if (!doc) {
              if (opts?.upsert && update.$setOnInsert) {
                deliveries.set(filter._id, { ...update.$setOnInsert })

                return Promise.resolve({ matchedCount: 1 })
              }

              return Promise.resolve({ matchedCount: 0 })
            }
            if (!matchesFilter(doc, filter)) return Promise.resolve({ matchedCount: 0 })
            if (update.$set) Object.assign(doc, update.$set)
            if (update.$unset) {
              for (const k of Object.keys(update.$unset)) Reflect.deleteProperty(doc, k)
            }

            return Promise.resolve({ matchedCount: 1 })
          },
          deleteOne: (filter: Record<string, unknown> & { _id: string }) => {
            const doc = deliveries.get(filter._id)

            if (doc && matchesFilter(doc, filter)) {
              deliveries.delete(filter._id)

              return Promise.resolve({ deletedCount: 1 })
            }

            return Promise.resolve({ deletedCount: 0 })
          },
        }
      }

      return {
        findOne: () => Promise.resolve(null),
        updateOne: () => Promise.resolve({ matchedCount: 0 }),
      }
    },
  }),
})
useConversationTurn({
  executeConversationTurn: async (data, _target, renderedText, _source, metadata) => {
    if (turnBlocker) await turnBlocker()
    executedTurns.push({ messageId: data.messageId, renderedText, metadata })
  },
  startConversationTurn: (data) => {
    startedDirectTurns.push({ sessionId: data.targetSessionId, messageId: data.messageId })

    return Promise.resolve({ status: 'started' as const, run: Promise.resolve('end_turn') })
  },
})

const { executeResourceBatch } = await import('@/lib/agent/resource-turn')
const { githubResourceEvents, routeResourceWebhook } = await import('@/lib/agent/resource-webhook')

function makeConversation(partial: Partial<AgentConversation> & { sessionId: string }) {
  return {
    userId: OWNER_ID,
    teamId: TEAM_ID,
    title: partial.sessionId,
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    ...partial,
  } as AgentConversation
}

const CRED_ACCESS = {
  githubInstallationIds: ['77'],
} as unknown as AgentConversation['credentialAccess']

beforeEach(() => {
  conversations.clear()
  deliveries.clear()
  activeMembers.clear()
  activeMembers.add(OWNER_ID)
  activeMembers.add(OTHER_ID)
  linkedGithubActorId = OWNER_ID
  bindingAllowList = undefined
  githubRepoPermission = { status: 200, permission: 'write' }
  turnBlocker = null
  executedTurns.length = 0
  startedDirectTurns.length = 0
  queuedTurns.length = 0

  conversations.set(
    'private-bot',
    makeConversation({
      sessionId: 'private-bot',
      avatar: '05-rembrandt',
      agentRuntime: 'claude-code',
      credentialAccess: CRED_ACCESS,
    }),
  )
  conversations.set(
    'other-bot',
    makeConversation({
      sessionId: 'other-bot',
      avatar: '06-vermeer',
      agentRuntime: 'claude-code',
      credentialAccess: CRED_ACCESS,
    }),
  )
  conversations.set(
    'task-1',
    makeConversation({
      sessionId: 'task-1',
      parentSessionId: 'private-bot',
      credentialAccess: CRED_ACCESS,
    }),
  )
  // Unmarked 2-level descendant (private-bot -> task-1 -> sub-task-2) with no webhookDispatched flag.
  conversations.set(
    'sub-task-2',
    makeConversation({
      sessionId: 'sub-task-2',
      parentSessionId: 'task-1',
      credentialAccess: CRED_ACCESS,
      linkedResources: [RESOURCE],
    }),
  )
})

describe('resource-guard ancestry, human PR actions + canPush, worker revalidation & early reservation', () => {
  test('enforces canPush on Bot sessions for PR opened and synchronize without setting routed.actor for ordinary sessions', async () => {
    const prPayload = {
      action: 'opened',
      installation: { id: 77 },
      repository: { id: 900, full_name: 'acme/app' },
      sender: { id: 9001, type: 'User', login: 'alice' },
      pull_request: { number: 56 },
    }

    // Ordinary sessions keep upstream PR behavior (routed.actor stays undefined); Bot sessions
    // still resolve the GitHub actor via authorizeGithubResourceWake + resolvePushActor.
    expect(githubResourceEvents('pull_request', prPayload)[0]?.actor).toBeUndefined()
    expect(
      githubResourceEvents('pull_request', { ...prPayload, action: 'synchronize' })[0]?.actor,
    ).toBeUndefined()

    // Human sender WITHOUT push permission is blocked on PR opened and synchronize for Bot sessions.
    githubRepoPermission = { status: 200, permission: 'read' }
    await routeResourceWebhook('pull_request', prPayload, 'del-open-no-push')
    await routeResourceWebhook(
      'pull_request',
      { ...prPayload, action: 'synchronize' },
      'del-sync-no-push',
    )
    expect(queuedTurns).toEqual([])

    // Human sender WITH write permission wakes and carries full GitHub/Bot metadata.
    githubRepoPermission = { status: 200, permission: 'write' }
    await routeResourceWebhook(
      'pull_request',
      { ...prPayload, action: 'synchronize' },
      'del-sync-push-ok',
    )
    expect(queuedTurns).toHaveLength(1)
    expect(queuedTurns[0]).toMatchObject({
      sessionId: 'sub-task-2',
      actorUserId: OWNER_ID,
      githubActorLogin: 'alice',
      githubSenderId: '9001',
      repoFullName: 'acme/app',
      installationId: 77,
      botSessionId: 'private-bot',
    })
  })

  test('enforces private Bot auth across 2+ ancestor levels for PR opened/synchronize', async () => {
    const subTask = conversations.get('sub-task-2')!
    const prSyncPayload = {
      action: 'synchronize',
      installation: { id: 77 },
      repository: { id: 900, full_name: 'acme/app' },
      sender: { id: 9001, type: 'User', login: 'external-or-teammate' },
      pull_request: { number: 56 },
    }

    linkedGithubActorId = OTHER_ID
    expect(
      await authorizeGithubResourceWake(subTask, RESOURCE, {
        event: 'pull_request',
        deliveryId: 'del-sync-1',
        ci: false,
        payload: prSyncPayload,
      }),
    ).toEqual({ allow: false })

    linkedGithubActorId = null
    expect(
      await authorizeGithubResourceWake(subTask, RESOURCE, {
        event: 'pull_request',
        deliveryId: 'del-open-1',
        ci: false,
        payload: { ...prSyncPayload, action: 'opened' },
      }),
    ).toEqual({ allow: false })

    linkedGithubActorId = OWNER_ID
    expect(
      await authorizeGithubResourceWake(subTask, RESOURCE, {
        event: 'pull_request',
        deliveryId: 'del-sync-2',
        ci: false,
        payload: prSyncPayload,
      }),
    ).toEqual({
      allow: true,
      botSessionId: 'private-bot',
      actorUserId: OWNER_ID,
      githubActorLogin: 'external-or-teammate',
      githubSenderId: '9001',
      repoFullName: 'acme/app',
      installationId: 77,
    })

    expect(
      await authorizeGithubResourceWake(subTask, RESOURCE, {
        event: 'check_suite',
        deliveryId: 'del-ci-1',
        ci: true,
        payload: { sender: { id: 1, type: 'Bot' } },
      }),
    ).toEqual({ allow: true, botSessionId: 'private-bot', automated: true })
  })

  test('worker revalidates Bot ancestor match, canPush, actor binding, membership, and allowlist', async () => {
    const subTask = conversations.get('sub-task-2')!
    const job: ResourceTurn = {
      sessionId: 'sub-task-2',
      resourceId: RESOURCE.id,
      messageId: canonicalGithubDeliveryMessageId('sub-task-2', 'del-q-1'),
      summary: 'GitHub pull_request.synchronize.',
      deliveryId: 'del-q-1',
      actorUserId: OWNER_ID,
      githubActorLogin: 'alice',
      githubSenderId: '9001',
      repoFullName: 'acme/app',
      installationId: 77,
      botSessionId: 'private-bot',
    }

    expect(await revalidateResourceTurnActor(subTask, RESOURCE, job)).toBe(true)

    // Ancestor Bot changed while job was queued -> fails closed.
    conversations.get('task-1')!.parentSessionId = 'other-bot'
    expect(await revalidateResourceTurnActor(subTask, RESOURCE, job)).toBe(false)
    conversations.get('task-1')!.parentSessionId = 'private-bot'

    // Repository push permission revoked while queued -> fails closed.
    githubRepoPermission = { status: 200, permission: 'read' }
    expect(await revalidateResourceTurnActor(subTask, RESOURCE, job)).toBe(false)
    githubRepoPermission = { status: 200, permission: 'write' }

    // Missing actorUserId or githubActorLogin on non-automated Bot job fails closed.
    expect(
      await revalidateResourceTurnActor(subTask, RESOURCE, { ...job, actorUserId: undefined }),
    ).toBe(false)
    expect(
      await revalidateResourceTurnActor(subTask, RESOURCE, {
        ...job,
        githubActorLogin: undefined,
      }),
    ).toBe(false)

    // GitHub sender unlinked while queued -> fails closed.
    linkedGithubActorId = null
    expect(await revalidateResourceTurnActor(subTask, RESOURCE, job)).toBe(false)
    linkedGithubActorId = OWNER_ID

    // Actor removed from integration allowlist while queued is rejected.
    bindingAllowList = ['someone-else']
    expect(await revalidateResourceTurnActor(subTask, RESOURCE, job)).toBe(false)
    bindingAllowList = undefined

    // Actor removed from team while queued is rejected.
    activeMembers.delete(OWNER_ID)
    expect(await revalidateResourceTurnActor(subTask, RESOURCE, job)).toBe(false)
  })

  test('early atomic (deliveryId, sessionId) reservation blocks concurrent direct bot-dispatch during resource-window and mid-batch turn', async () => {
    const subTask = conversations.get('sub-task-2')!
    const bot = conversations.get('private-bot')!
    const decision = {
      allow: true as const,
      botSessionId: 'private-bot',
      actorUserId: OWNER_ID,
      githubActorLogin: 'alice',
      githubSenderId: '9001',
      repoFullName: 'acme/app',
      installationId: 77,
    }

    // 1. Primary and secondary deliveries enter the durable resource queue (simulating resource-window).
    expect(
      await enqueueGuardedResourceTurn(
        subTask,
        RESOURCE,
        { deliveryId: 'del-win-1', summary: 'GitHub pull_request.synchronize.', decision },
        (job) => {
          queuedTurns.push(job)

          return Promise.resolve()
        },
      ),
    ).toBe(true)
    expect(
      await enqueueGuardedResourceTurn(
        subTask,
        RESOURCE,
        { deliveryId: 'del-win-2', summary: 'GitHub issue_comment.created.', decision },
        (job) => {
          queuedTurns.push(job)

          return Promise.resolve()
        },
      ),
    ).toBe(true)
    expect(queuedTurns).toHaveLength(2)

    // 2. BEFORE executeResourceBatch even completes (while del-win-2 sits in resource-window AND mid-turn),
    // a concurrent direct bot-dispatch for del-win-2 contends for the SAME atomic reservation -> blocked!
    let finishTurn!: () => void
    const midTurnGate = new Promise<void>((resolve) => {
      finishTurn = resolve
    })

    turnBlocker = () => midTurnGate
    const batchPromise = executeResourceBatch([queuedTurns[0]!, queuedTurns[1]!])

    await new Promise((resolve) => setTimeout(resolve, 15))
    const competingDirect = await dispatchTurnToBot({
      provider: 'github',
      deliveryId: 'del-win-2',
      resourceKey: RESOURCE.key,
      resource: {
        key: RESOURCE.key,
        provider: 'github',
        integrationId: '77',
        resourceId: '900/56',
        repository: 'acme/app',
        number: 56,
        title: 'PR #56',
        state: 'open',
        url: RESOURCE.url,
      },
      bot,
      verifiedActorUserId: OWNER_ID,
      sessionTitle: 'PR #56',
      promptText: 'prompt',
      deps: {
        ensureLinkedSession: () => Promise.resolve({ kind: 'ok', session: subTask }),
      },
    })

    expect(competingDirect).toMatchObject({
      dispatched: false,
      handledSessionId: 'sub-task-2',
      commentNeeded: false,
      reason: 'duplicate_delivery',
    })
    expect(startedDirectTurns).toEqual([])

    finishTurn()
    await batchPromise

    expect(executedTurns).toHaveLength(1)
    const turn = executedTurns[0]!
    const rendered = renderAttributedMessage(turn.messageId, turn.renderedText, turn.metadata)
    const [beforeFence] = rendered.split('<github-resource-batch>')

    expect(beforeFence).not.toContain('github.com')
    expect(beforeFence).not.toContain('acme/app')
    expect(rendered).toContain('<github-resource-batch>')

    expect(
      await findAcceptedDelivery({
        provider: 'github',
        deliveryId: 'del-win-1',
        resourceKey: RESOURCE.key,
        botId: 'private-bot',
      }),
    ).toEqual({ sessionId: 'sub-task-2', commentPosted: true })
    expect(
      await findAcceptedDelivery({
        provider: 'github',
        deliveryId: 'del-win-2',
        resourceKey: RESOURCE.key,
        botId: 'private-bot',
      }),
    ).toEqual({ sessionId: 'sub-task-2', commentPosted: true })
  })

  test('worker reconciles pending session-delivery left after post-enqueue crash without deadlocking BullMQ jobId', async () => {
    const jobMessageId = canonicalGithubDeliveryMessageId('sub-task-2', 'del-crash-post-add')
    const job: ResourceTurn = {
      sessionId: 'sub-task-2',
      resourceId: RESOURCE.id,
      messageId: jobMessageId,
      summary: 'GitHub pull_request.synchronize.',
      deliveryId: 'del-crash-post-add',
      actorUserId: OWNER_ID,
      githubActorLogin: 'alice',
      githubSenderId: '9001',
      repoFullName: 'acme/app',
      installationId: 77,
      botSessionId: 'private-bot',
    }

    // Simulate producer claiming session-delivery and enqueuing job in BullMQ, then crashing BEFORE markSessionDeliveryAdmitted.
    const claimed = await claimSessionDelivery({
      provider: 'github',
      deliveryId: 'del-crash-post-add',
      sessionId: 'sub-task-2',
      resourceKey: RESOURCE.key,
      botId: 'private-bot',
      teamId: TEAM_ID,
      ownerId: OWNER_ID,
      source: 'resource_webhook',
      jobId: jobMessageId,
    })

    expect(claimed.kind).toBe('claimed')
    const key = buildSessionDeliveryKey('github', 'del-crash-post-add', 'sub-task-2')

    expect(deliveries.get(key)?.status).toBe('pending')

    // Worker executes immediately (lease STILL active!): reconciles pending -> dispatched -> confirmed on attempt 1!
    await executeResourceBatch([job])
    expect(executedTurns).toHaveLength(1)
    expect(deliveries.get(key)?.status).toBe('confirmed')
    // Lease duration is strictly shorter than BullMQ's 6-attempt exponential backoff window (~155s).
    expect(SESSION_DELIVERY_LEASE_MS).toBeLessThanOrEqual(30_000)
  })

  test('preserves real producer when expired pending lease already has a durable BullMQ job, and recovers via findAdmittedDeliveryForBot', async () => {
    const t0 = new Date('2026-12-17T00:00:00Z')
    const tExpired = new Date(t0.getTime() + SESSION_DELIVERY_LEASE_MS + 1_000)
    const jobId = canonicalGithubDeliveryMessageId('sub-task-2', 'del-bull-takeover')
    const first = await claimSessionDelivery(
      {
        provider: 'github',
        deliveryId: 'del-bull-takeover',
        sessionId: 'sub-task-2',
        resourceKey: RESOURCE.key,
        botId: 'private-bot',
        teamId: TEAM_ID,
        ownerId: OWNER_ID,
        source: 'resource_webhook',
        jobId,
      },
      t0,
    )

    expect(first.kind).toBe('claimed')

    // Expired pending lease has an in-flight `waiting` job from `resource_webhook`:
    // bot_dispatch MUST NOT overwrite `admittedBy` AND MUST NOT prematurely promote to `dispatched`!
    const waitingTakeover = await claimSessionDelivery(
      {
        provider: 'github',
        deliveryId: 'del-bull-takeover',
        sessionId: 'sub-task-2',
        resourceKey: RESOURCE.key,
        botId: 'private-bot',
        teamId: TEAM_ID,
        ownerId: OWNER_ID,
        source: 'bot_dispatch',
        jobId,
      },
      tExpired,
      (id) =>
        Promise.resolve(
          id === jobId
            ? { kind: 'admitted' as const, source: 'resource_webhook' as const, state: 'waiting' }
            : { kind: 'missing' as const },
        ),
    )

    expect(waitingTakeover).toEqual({
      kind: 'in_flight',
      admittedBy: 'resource_webhook',
      jobId,
    })
    const key = buildSessionDeliveryKey('github', 'del-bull-takeover', 'sub-task-2')

    expect(deliveries.get(key)).toMatchObject({
      status: 'pending',
      admittedBy: 'resource_webhook',
    })

    // Once `resource_webhook`'s job positively finishes (`state: 'completed'` with `executed: true`),
    // promotion to `dispatched/resource_webhook` succeeds and preserves the real producer!
    const completedTakeover = await claimSessionDelivery(
      {
        provider: 'github',
        deliveryId: 'del-bull-takeover',
        sessionId: 'sub-task-2',
        resourceKey: RESOURCE.key,
        botId: 'private-bot',
        teamId: TEAM_ID,
        ownerId: OWNER_ID,
        source: 'bot_dispatch',
        jobId,
      },
      tExpired,
      (id) =>
        Promise.resolve(
          id === jobId
            ? { kind: 'admitted' as const, source: 'resource_webhook' as const, state: 'completed' }
            : { kind: 'missing' as const },
        ),
    )

    expect(completedTakeover).toEqual({
      kind: 'already_admitted',
      admittedBy: 'resource_webhook',
      sessionId: 'sub-task-2',
    })
    expect(deliveries.get(key)).toMatchObject({
      status: 'dispatched',
      admittedBy: 'resource_webhook',
    })

    // findAdmittedDeliveryForBot locates the admitted record by (provider, deliveryId, resourceKey, botId) without sessionId.
    expect(
      await findAdmittedDeliveryForBot(
        {
          provider: 'github',
          deliveryId: 'del-bull-takeover',
          resourceKey: RESOURCE.key,
          botId: 'private-bot',
        },
        tExpired,
      ),
    ).toEqual({
      kind: 'already_admitted',
      sessionId: 'sub-task-2',
      admittedBy: 'resource_webhook',
    })

    // Failed or unknown BullMQ job state MUST NOT be promoted to dispatched and MUST NOT allow producer overwrite.
    const failedJobId = canonicalGithubDeliveryMessageId('sub-task-2', 'del-failed-state')

    await claimSessionDelivery(
      {
        provider: 'github',
        deliveryId: 'del-failed-state',
        sessionId: 'sub-task-2',
        resourceKey: RESOURCE.key,
        botId: 'private-bot',
        teamId: TEAM_ID,
        ownerId: OWNER_ID,
        source: 'resource_webhook',
        jobId: failedJobId,
      },
      t0,
    )
    expect(
      await claimSessionDelivery(
        {
          provider: 'github',
          deliveryId: 'del-failed-state',
          sessionId: 'sub-task-2',
          resourceKey: RESOURCE.key,
          botId: 'private-bot',
          teamId: TEAM_ID,
          ownerId: OWNER_ID,
          source: 'bot_dispatch',
          jobId: failedJobId,
        },
        tExpired,
        failedResourceInspect,
      ),
    ).toEqual({ kind: 'in_flight', admittedBy: 'resource_webhook', jobId: failedJobId })
    expect(
      deliveries.get(buildSessionDeliveryKey('github', 'del-failed-state', 'sub-task-2')),
    ).toMatchObject({ status: 'pending', admittedBy: 'resource_webhook' })
    expect(
      await findAdmittedDeliveryForBot(
        {
          provider: 'github',
          deliveryId: 'del-failed-state',
          resourceKey: RESOURCE.key,
          botId: 'private-bot',
        },
        tExpired,
        failedResourceInspect,
      ),
    ).toEqual({ kind: 'in_flight', sessionId: 'sub-task-2', admittedBy: 'resource_webhook' })

    expect(
      await claimSessionDelivery(
        {
          provider: 'github',
          deliveryId: 'del-failed-state',
          sessionId: 'sub-task-2',
          resourceKey: RESOURCE.key,
          botId: 'private-bot',
          teamId: TEAM_ID,
          ownerId: OWNER_ID,
          source: 'bot_dispatch',
          jobId: failedJobId,
        },
        tExpired,
        unknownResourceInspect,
      ),
    ).toEqual({ kind: 'in_flight', admittedBy: 'resource_webhook', jobId: failedJobId })
    expect(
      deliveries.get(buildSessionDeliveryKey('github', 'del-failed-state', 'sub-task-2')),
    ).toMatchObject({ status: 'pending', admittedBy: 'resource_webhook' })

    // When NO BullMQ job exists for an expired pending lease, reclamation proceeds normally.
    const orphanJobId = canonicalGithubDeliveryMessageId('sub-task-2', 'del-orphan')

    await claimSessionDelivery(
      {
        provider: 'github',
        deliveryId: 'del-orphan',
        sessionId: 'sub-task-2',
        resourceKey: RESOURCE.key,
        botId: 'private-bot',
        teamId: TEAM_ID,
        ownerId: OWNER_ID,
        source: 'resource_webhook',
        jobId: orphanJobId,
      },
      t0,
    )
    const reclaimed = await claimSessionDelivery(
      {
        provider: 'github',
        deliveryId: 'del-orphan',
        sessionId: 'sub-task-2',
        resourceKey: RESOURCE.key,
        botId: 'private-bot',
        teamId: TEAM_ID,
        ownerId: OWNER_ID,
        source: 'bot_dispatch',
        jobId: orphanJobId,
      },
      tExpired,
      () => Promise.resolve({ kind: 'missing' as const }),
    )

    expect(reclaimed.kind).toBe('claimed')
    expect(
      deliveries.get(buildSessionDeliveryKey('github', 'del-orphan', 'sub-task-2')),
    ).toMatchObject({
      status: 'pending',
      admittedBy: 'bot_dispatch',
    })
  })

  test('re-reads MongoDB on CAS loss instead of faking already_admitted, refuses failed foreign promotion, and pins expired pending retries', async () => {
    const t0 = new Date('2026-12-17T01:00:00Z')
    const tExpired = new Date(t0.getTime() + SESSION_DELIVERY_LEASE_MS + 1_000)
    const casJobId = canonicalGithubDeliveryMessageId('sub-task-2', 'del-cas-loss')
    const casKey = buildSessionDeliveryKey('github', 'del-cas-loss', 'sub-task-2')

    await claimSessionDelivery(
      {
        provider: 'github',
        deliveryId: 'del-cas-loss',
        sessionId: 'sub-task-2',
        resourceKey: RESOURCE.key,
        botId: 'private-bot',
        teamId: TEAM_ID,
        ownerId: OWNER_ID,
        source: 'bot_dispatch',
        jobId: casJobId,
      },
      t0,
    )

    // 1. Simulate CAS loss in findAdmittedDeliveryForBot: during inspect, another actor rotates
    // `leaseToken` while the doc stays `pending`. Must re-read and return `in_flight`, NOT `already_admitted`!
    const casResult = await findAdmittedDeliveryForBot(
      {
        provider: 'github',
        deliveryId: 'del-cas-loss',
        resourceKey: RESOURCE.key,
        botId: 'private-bot',
      },
      tExpired,
      () => {
        const doc = deliveries.get(casKey)!

        doc.leaseToken = 'rotated-by-competitor'

        return Promise.resolve({
          kind: 'admitted' as const,
          source: 'bot_dispatch' as const,
          state: 'completed',
        })
      },
    )

    expect(casResult).toEqual({
      kind: 'in_flight',
      sessionId: 'sub-task-2',
      admittedBy: 'bot_dispatch',
    })
    expect(deliveries.get(casKey)?.status).toBe('pending')

    // 2. CAS loss in reconcileFailedDurableEnqueue while persisted doc is still `pending`:
    // MUST return 'rethrow' (never 'producer_conflict') and keep doc `pending`.
    const casConflict = await reconcileFailedDurableEnqueue({
      error: new QueuedJobProducerConflictError(
        'bot_dispatch',
        'resource_webhook',
        casJobId,
        'completed',
      ),
      provider: 'github',
      deliveryId: 'del-cas-loss',
      sessionId: 'sub-task-2',
      sessionDeliveryId: casKey,
      leaseToken: 'stale-lease-token',
      jobId: casJobId,
      release: () => Promise.resolve(),
    })

    expect(casConflict).toBe('rethrow')
    expect(deliveries.get(casKey)?.status).toBe('pending')

    // 3. Even if a QueuedJobProducerConflictError carried state 'failed', reconcileFailedDurableEnqueue
    // refuses promotion and returns 'rethrow'.
    const failedConflict = await reconcileFailedDurableEnqueue({
      error: new QueuedJobProducerConflictError(
        'bot_dispatch',
        'resource_webhook',
        casJobId,
        'failed',
      ),
      provider: 'github',
      deliveryId: 'del-cas-loss',
      sessionId: 'sub-task-2',
      sessionDeliveryId: casKey,
      leaseToken: 'rotated-by-competitor',
      jobId: casJobId,
      release: () => Promise.resolve(),
    })

    expect(failedConflict).toBe('rethrow')
    expect(deliveries.get(casKey)?.status).toBe('pending')

    // 4. Expired pending reservation whose job is currently `missing` in Redis returns
    // `retry_pinned_session` so retries stay bound to original (sessionId, jobId).
    const pinned = await findAdmittedDeliveryForBot(
      {
        provider: 'github',
        deliveryId: 'del-cas-loss',
        resourceKey: RESOURCE.key,
        botId: 'private-bot',
      },
      tExpired,
      () => Promise.resolve({ kind: 'missing' as const }),
    )

    expect(pinned).toEqual({
      kind: 'retry_pinned_session',
      sessionId: 'sub-task-2',
      jobId: casJobId,
    })
  })

  test('discarded bot_dispatch job marked completed with 0 turns NEVER promotes to dispatched/commentNeeded, and authorized worker resolves pending dispute via CAS', async () => {
    const t0 = new Date('2026-12-17T02:00:00Z')
    const tExpired = new Date(t0.getTime() + SESSION_DELIVERY_LEASE_MS + 1_000)
    const subTask = conversations.get('sub-task-2')!
    const bot = conversations.get('private-bot')!

    // Scenario A: pending expired -> resource_webhook reclaims pending -> late authorized bot_dispatch
    // job runs first on worker -> wins CAS on pending -> executes 1 turn and returns executed: true!
    const casTakeoverJobId = canonicalGithubDeliveryMessageId('sub-task-2', 'del-r10-cas')
    const casTakeoverKey = buildSessionDeliveryKey('github', 'del-r10-cas', 'sub-task-2')

    await claimSessionDelivery(
      {
        provider: 'github',
        deliveryId: 'del-r10-cas',
        sessionId: 'sub-task-2',
        resourceKey: RESOURCE.key,
        botId: 'private-bot',
        teamId: TEAM_ID,
        ownerId: OWNER_ID,
        source: 'bot_dispatch',
        jobId: casTakeoverJobId,
      },
      t0,
    )
    const rwClaim = await claimSessionDelivery(
      {
        provider: 'github',
        deliveryId: 'del-r10-cas',
        sessionId: 'sub-task-2',
        resourceKey: RESOURCE.key,
        botId: 'private-bot',
        teamId: TEAM_ID,
        ownerId: OWNER_ID,
        source: 'resource_webhook',
        jobId: casTakeoverJobId,
      },
      tExpired,
      () => Promise.resolve({ kind: 'missing' as const }),
    )

    expect(rwClaim.kind).toBe('claimed')
    expect(deliveries.get(casTakeoverKey)?.admittedBy).toBe('resource_webhook')

    let workerRuns = 0
    const lateBotJobData: BotDispatchTurnJob = {
      sessionId: 'sub-task-2',
      userId: OWNER_ID,
      teamId: TEAM_ID,
      messageId: casTakeoverJobId,
      locale: 'en-US',
      promptText: 'prompt',
      provider: 'github',
      senderName: 'GitHub Webhook',
      botSessionId: 'private-bot',
      deliveryId: 'del-r10-cas',
      resourceKey: RESOURCE.key,
      verifiedActorUserId: OWNER_ID,
      externalActor: {
        provider: 'github',
        providerUserId: '5001',
        login: 'alice',
        installationId: 77,
        repository: 'acme/app',
      },
      resourceScope: { key: RESOURCE.key, provider: 'github', integrationId: '77' },
      producer: 'bot_dispatch',
      enqueueNonce: 'nonce-r10-cas',
    }
    const casWorkerResult = await executeBotDispatchTurn(
      { data: lateBotJobData, moveToDelayed: () => Promise.resolve() },
      'tok-r10-a',
      {
        getConversation: () => Promise.resolve(subTask),
        hasPendingMessage: () => Promise.resolve(false),
        hasPersistedMessage: () => Promise.resolve(false),
        claimSessionRun: () =>
          Promise.resolve(() => {
            return
          }),
        runTurn: () => {
          workerRuns += 1

          return Promise.resolve('end_turn')
        },
        getMembership: () => Promise.resolve({ role: 'MEMBER' } as never),
        resolveBotAncestor: () => Promise.resolve(bot),
        checkCredentialAllowed: () => Promise.resolve(true),
        resolveVerifiedActor: () => Promise.resolve(OWNER_ID),
        checkGithubWrite: () => Promise.resolve('allowed'),
        reconcileSessionDelivery: reconcileWorkerSessionDelivery,
      },
    )

    expect(casWorkerResult).toEqual({
      executed: true,
      producer: 'bot_dispatch',
      jobId: casTakeoverJobId,
      enqueueNonce: 'nonce-r10-cas',
    })
    expect(workerRuns).toBe(1)
    expect(deliveries.get(casTakeoverKey)).toMatchObject({
      status: 'dispatched',
      admittedBy: 'bot_dispatch',
    })

    // Scenario B: discarded late bot_dispatch job runs with 0 turns (e.g. auth denied) -> BullMQ marks
    // completed with returnvalue { executed: false } -> MUST NOT promote to dispatched/bot_dispatch
    // or enable commentNeeded: true, AND resource_webhook cleanly removes the stale shell & enqueues!
    const discardedJobId = canonicalGithubDeliveryMessageId('sub-task-2', 'del-r10-discard')
    const discardedKey = buildSessionDeliveryKey('github', 'del-r10-discard', 'sub-task-2')

    await claimSessionDelivery(
      {
        provider: 'github',
        deliveryId: 'del-r10-discard',
        sessionId: 'sub-task-2',
        resourceKey: RESOURCE.key,
        botId: 'private-bot',
        teamId: TEAM_ID,
        ownerId: OWNER_ID,
        source: 'bot_dispatch',
        jobId: discardedJobId,
      },
      t0,
    )
    await claimSessionDelivery(
      {
        provider: 'github',
        deliveryId: 'del-r10-discard',
        sessionId: 'sub-task-2',
        resourceKey: RESOURCE.key,
        botId: 'private-bot',
        teamId: TEAM_ID,
        ownerId: OWNER_ID,
        source: 'resource_webhook',
        jobId: discardedJobId,
      },
      tExpired,
      () => Promise.resolve({ kind: 'missing' as const }),
    )

    let discardedRuns = 0
    const discardedJobData: BotDispatchTurnJob = {
      ...lateBotJobData,
      messageId: discardedJobId,
      deliveryId: 'del-r10-discard',
      enqueueNonce: 'nonce-r10-discard',
    }
    const discardedResult = await executeBotDispatchTurn(
      { data: discardedJobData, moveToDelayed: () => Promise.resolve() },
      'tok-r10-b',
      {
        getConversation: () => Promise.resolve(subTask),
        hasPendingMessage: () => Promise.resolve(false),
        hasPersistedMessage: () => Promise.resolve(false),
        claimSessionRun: () =>
          Promise.resolve(() => {
            return
          }),
        runTurn: () => {
          discardedRuns += 1

          return Promise.resolve('end_turn')
        },
        getMembership: () => Promise.resolve({ role: 'MEMBER' } as never),
        resolveBotAncestor: () => Promise.resolve(bot),
        checkCredentialAllowed: () => Promise.resolve(true),
        resolveVerifiedActor: () => Promise.resolve(OWNER_ID),
        checkGithubWrite: () => Promise.resolve('denied'),
        reconcileSessionDelivery: reconcileWorkerSessionDelivery,
      },
    )

    expect(discardedResult).toEqual({
      executed: false,
      producer: 'bot_dispatch',
      jobId: discardedJobId,
      reason: 'authorization_denied',
    })
    expect(discardedRuns).toBe(0)

    const bullJobs = new Map<string, BullJobLike>()
    const makeBullJob = (
      id: string,
      name: string,
      data: unknown,
      state: string,
      returnvalue?: unknown,
    ): BullJobLike => ({
      id,
      name,
      data,
      returnvalue,
      getState: () => Promise.resolve(state),
      remove: () => {
        bullJobs.delete(id)

        return Promise.resolve()
      },
    })
    const bullQueue: BullQueueLike = {
      getJob: (id) => Promise.resolve(bullJobs.get(id)),
      add: (name, data, opts) => {
        const id = String(opts.jobId)

        if (!bullJobs.has(id)) bullJobs.set(id, makeBullJob(id, name, data, 'waiting'))

        return Promise.resolve(makeBullJob(id, name, data, 'waiting'))
      },
      removeIfMatches: async (id: string, expected: ExpectedStaleJobMatch) => {
        const current = bullJobs.get(id)

        if (!current) return false
        const source = resolveJobProducer(current)

        if (!source) return false
        const state = await current.getState()

        if (state !== 'completed' || isPositiveExecutionResult(current, source)) return false
        if (jobInstanceFingerprint(current, source) !== expected.fingerprint) return false
        bullJobs.delete(id)

        return true
      },
    }

    bullJobs.set(
      discardedJobId,
      makeBullJob(
        discardedJobId,
        'bot-dispatch-turn',
        discardedJobData,
        'completed',
        discardedResult,
      ),
    )

    const inspectQueue = (id: string) => inspectQueuedJobOnQueue(bullQueue, id)

    expect(await inspectQueue(discardedJobId)).toEqual({
      kind: 'not_executed',
      source: 'bot_dispatch',
      state: 'completed',
    })

    // findAdmittedDeliveryForBot MUST NOT promote the discarded completed job to dispatched/already_admitted!
    const tAfterSecondLease = new Date(tExpired.getTime() + SESSION_DELIVERY_LEASE_MS + 1_000)

    expect(
      await findAdmittedDeliveryForBot(
        {
          provider: 'github',
          deliveryId: 'del-r10-discard',
          resourceKey: RESOURCE.key,
          botId: 'private-bot',
        },
        tAfterSecondLease,
        inspectQueue,
      ),
    ).toEqual({
      kind: 'retry_pinned_session',
      sessionId: 'sub-task-2',
      jobId: discardedJobId,
    })
    expect(deliveries.get(discardedKey)?.status).toBe('pending')

    // resource_webhook re-enqueues cleanly under the same jobId (clearing the stale non-executed completed shell)!
    await enqueueVerifiedJobOnQueue(
      bullQueue,
      'resource-session-turn',
      {
        sessionId: 'sub-task-2',
        resourceId: RESOURCE.id,
        messageId: discardedJobId,
        producer: 'resource_webhook',
        enqueueNonce: 'nonce-r10-rw',
      },
      { jobId: discardedJobId },
      'resource_webhook',
    )
    expect(await inspectQueue(discardedJobId)).toEqual({
      kind: 'admitted',
      source: 'resource_webhook',
      state: 'waiting',
    })
  })

  test('reconcileFailedDurableEnqueue NEVER promotes an active conflict to dispatched when that worker finishes with executed=false', async () => {
    const t0 = new Date('2026-12-17T03:00:00Z')
    const tExpired = new Date(t0.getTime() + SESSION_DELIVERY_LEASE_MS + 1_000)
    const activeConflictJobId = canonicalGithubDeliveryMessageId('sub-task-2', 'del-r11-active')
    const activeConflictKey = buildSessionDeliveryKey('github', 'del-r11-active', 'sub-task-2')

    // 1. resource_webhook owns a pending sessionDelivery row.
    const rwClaim = await claimSessionDelivery(
      {
        provider: 'github',
        deliveryId: 'del-r11-active',
        sessionId: 'sub-task-2',
        resourceKey: RESOURCE.key,
        botId: 'private-bot',
        teamId: TEAM_ID,
        ownerId: OWNER_ID,
        source: 'resource_webhook',
        jobId: activeConflictJobId,
      },
      t0,
    )

    expect(rwClaim.kind).toBe('claimed')
    const rwLease = rwClaim.kind === 'claimed' ? rwClaim.leaseToken : ''

    // 2. bot_dispatch ('old') currently holds an ACTIVE BullMQ job on the same jobId.
    const bullJobs = new Map<string, BullJobLike>()
    const activeJob = { state: 'active', returnvalue: undefined as unknown }
    const botJobData = {
      producer: 'bot_dispatch',
      enqueueNonce: 'old',
      botSessionId: 'private-bot',
      deliveryId: 'del-r11-active',
    }
    const makeStored = (
      id: string,
      name: string,
      data: unknown,
      getState: () => Promise<string>,
      getReturn?: () => unknown,
    ): BullJobLike => ({
      id,
      name,
      data,
      get returnvalue() {
        return getReturn?.()
      },
      getState,
    })

    bullJobs.set(
      activeConflictJobId,
      makeStored(
        activeConflictJobId,
        'bot-dispatch-turn',
        botJobData,
        () => Promise.resolve(activeJob.state),
        () => activeJob.returnvalue,
      ),
    )

    const bullQueue: BullQueueLike = {
      getJob: (id) => Promise.resolve(bullJobs.get(id)),
      add: (name, data, opts) => {
        const id = String(opts.jobId)

        if (!bullJobs.has(id)) {
          bullJobs.set(
            id,
            makeStored(id, name, data, () => Promise.resolve('waiting')),
          )
        }

        return Promise.resolve(makeStored(id, name, data, () => Promise.resolve('waiting')))
      },
      removeIfMatches: async (id: string, expected: ExpectedStaleJobMatch) => {
        const current = bullJobs.get(id)

        if (!current) return false
        const source = resolveJobProducer(current)

        if (!source) return false
        const state = await current.getState()

        if (state !== 'completed' || isPositiveExecutionResult(current, source)) return false
        if (jobInstanceFingerprint(current, source) !== expected.fingerprint) return false
        bullJobs.delete(id)

        return true
      },
    }

    // 3. resource_webhook calls enqueueVerifiedJobOnQueue and catches QueuedJobProducerConflictError(state: 'active').
    let caughtError: unknown

    try {
      await enqueueVerifiedJobOnQueue(
        bullQueue,
        'resource-session-turn',
        {
          sessionId: 'sub-task-2',
          resourceId: RESOURCE.id,
          messageId: activeConflictJobId,
          producer: 'resource_webhook',
          enqueueNonce: 'rw-1',
        },
        { jobId: activeConflictJobId },
        'resource_webhook',
      )
    } catch (error) {
      caughtError = error
    }
    expect(caughtError).toBeInstanceOf(QueuedJobProducerConflictError)
    expect((caughtError as QueuedJobProducerConflictError).state).toBe('active')

    // 4. Immediately, bot_dispatch finishes with executed: false (`authorization_denied`, 0 turns!).
    activeJob.state = 'completed'
    activeJob.returnvalue = {
      executed: false,
      producer: 'bot_dispatch',
      jobId: activeConflictJobId,
      reason: 'authorization_denied',
    }

    // 5. reconcileFailedDurableEnqueue MUST NOT promote pending -> dispatched/bot_dispatch!
    const action = await reconcileFailedDurableEnqueue({
      error: caughtError,
      provider: 'github',
      deliveryId: 'del-r11-active',
      sessionId: 'sub-task-2',
      sessionDeliveryId: activeConflictKey,
      leaseToken: rwLease,
      jobId: activeConflictJobId,
      release: () => Promise.resolve(),
    })

    expect(action).toBe('rethrow')
    expect(deliveries.get(activeConflictKey)).toMatchObject({
      status: 'pending',
      admittedBy: 'resource_webhook',
    })

    // 6. Inspection reports `not_executed`, and findAdmittedDeliveryForBot NEVER returns `already_admitted`!
    const inspect = (id: string) => inspectQueuedJobOnQueue(bullQueue, id)

    expect(await inspect(activeConflictJobId)).toEqual({
      kind: 'not_executed',
      source: 'bot_dispatch',
      state: 'completed',
    })
    expect(
      await findAdmittedDeliveryForBot(
        {
          provider: 'github',
          deliveryId: 'del-r11-active',
          resourceKey: RESOURCE.key,
          botId: 'private-bot',
        },
        tExpired,
        inspect,
      ),
    ).toEqual({
      kind: 'retry_pinned_session',
      sessionId: 'sub-task-2',
      jobId: activeConflictJobId,
    })

    // 7. Next retry cleanly removes the stale non-executed completed shell and enqueues resource_webhook!
    await enqueueVerifiedJobOnQueue(
      bullQueue,
      'resource-session-turn',
      {
        sessionId: 'sub-task-2',
        resourceId: RESOURCE.id,
        messageId: activeConflictJobId,
        producer: 'resource_webhook',
        enqueueNonce: 'rw-2',
      },
      { jobId: activeConflictJobId },
      'resource_webhook',
    )
    expect(await inspect(activeConflictJobId)).toEqual({
      kind: 'admitted',
      source: 'resource_webhook',
      state: 'waiting',
    })
  })
})
