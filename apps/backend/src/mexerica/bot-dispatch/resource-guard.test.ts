import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { renderAttributedMessage } from '@/lib/agent/message-metadata'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useConversationTurn } from '@/lib/test/doubles/conversation-turn'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useModels } from '@/lib/test/doubles/models'

import { findAcceptedDelivery } from './idempotency'
import {
  authorizeGithubResourceWake,
  canonicalGithubDeliveryMessageId,
  revalidateResourceTurnActor,
} from './resource-guard'

import type { AgentConversation } from '@/lib/agent/db'
import type { ResourceTurn } from '@/lib/agent/resource-webhook'
import type { SessionResource } from '@/lib/agent/session-resources'

const TEAM_OID = new ObjectId('65f000000000000000000055')
const TEAM_ID = TEAM_OID.toHexString()
const OWNER_ID = 'owner-1'
const OTHER_ID = 'teammate-2'

const conversations = new Map<string, AgentConversation>()
const deliveries = new Map<string, Record<string, unknown>>()
const activeMembers = new Set<string>()
let linkedGithubActorId: string | null = OWNER_ID
let bindingAllowList: string[] | undefined
const executedTurns: {
  messageId: string
  renderedText: string
  metadata: unknown
}[] = []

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

useIdentity({
  getTeamMembership: (userId: string) =>
    Promise.resolve(activeMembers.has(userId) ? ({ role: 'MEMBER' } as never) : null),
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
useAgentDb({
  getConversationBySessionId: (sessionId: string) =>
    Promise.resolve(conversations.get(sessionId) ?? null),
  agentConversations: () => ({
    findOne: (filter: { sessionId?: string }) =>
      Promise.resolve(filter.sessionId ? (conversations.get(filter.sessionId) ?? null) : null),
  }),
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

useDb({
  db: () => ({
    collection: (name: string) => {
      if (name === 'personal_credentials') return makePersonalCredentialsCollection()
      if (name === 'mexerica_bot_dispatch_deliveries') {
        return {
          findOne: (filter: {
            _id?: string
            provider?: string
            deliveryId?: string
            sessionId?: string
            status?: { $ne?: string; $in?: string[] }
          }) => {
            if (filter._id) {
              const doc = deliveries.get(filter._id)

              if (!doc) return Promise.resolve(null)
              if (filter.status?.$ne && doc.status === filter.status.$ne)
                return Promise.resolve(null)

              return Promise.resolve({ ...doc })
            }
            for (const doc of deliveries.values()) {
              if (
                doc.provider === filter.provider &&
                doc.deliveryId === filter.deliveryId &&
                doc.sessionId === filter.sessionId
              ) {
                return Promise.resolve({ ...doc })
              }
            }

            return Promise.resolve(null)
          },
          updateOne: (
            filter: { _id: string },
            update: { $setOnInsert?: Record<string, unknown> },
            opts?: { upsert?: boolean },
          ) => {
            if (!deliveries.has(filter._id) && opts?.upsert && update.$setOnInsert) {
              deliveries.set(filter._id, { ...update.$setOnInsert })
            }

            return Promise.resolve({ matchedCount: 1 })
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
  executeConversationTurn: (data, _target, renderedText, _source, metadata) => {
    executedTurns.push({ messageId: data.messageId, renderedText, metadata })

    return Promise.resolve()
  },
})

const { executeResourceBatch } = await import('@/lib/agent/resource-turn')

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
  executedTurns.length = 0

  conversations.set(
    'private-bot',
    makeConversation({
      sessionId: 'private-bot',
      avatar: '05-rembrandt',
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

describe('resource-guard ancestry, human PR actions, worker revalidation & batch receipts', () => {
  test('enforces private Bot auth across 2+ ancestor levels AND for PR opened/synchronize without routed.actor', async () => {
    const subTask = conversations.get('sub-task-2')!
    const prSyncPayload = {
      action: 'synchronize',
      installation: { id: 77 },
      repository: { id: 900, full_name: 'acme/app' },
      sender: { id: 9001, type: 'User', login: 'external-or-teammate' },
      pull_request: { number: 56 },
    }

    // Teammate who is not owner of private-bot is denied on PR synchronize of sub-task-2.
    linkedGithubActorId = OTHER_ID
    expect(
      await authorizeGithubResourceWake(subTask, RESOURCE, {
        event: 'pull_request',
        deliveryId: 'del-sync-1',
        ci: false,
        payload: prSyncPayload,
      }),
    ).toEqual({ allow: false })

    // Unlinked GitHub user is denied on PR opened of sub-task-2.
    linkedGithubActorId = null
    expect(
      await authorizeGithubResourceWake(subTask, RESOURCE, {
        event: 'pull_request',
        deliveryId: 'del-open-1',
        ci: false,
        payload: { ...prSyncPayload, action: 'opened' },
      }),
    ).toEqual({ allow: false })

    // Verified owner of private-bot is allowed and carries actorUserId + botSessionId.
    linkedGithubActorId = OWNER_ID
    expect(
      await authorizeGithubResourceWake(subTask, RESOURCE, {
        event: 'pull_request',
        deliveryId: 'del-sync-2',
        ci: false,
        payload: prSyncPayload,
      }),
    ).toEqual({ allow: true, botSessionId: 'private-bot', actorUserId: OWNER_ID })

    // Automated CI events remain allowed with automated: true.
    expect(
      await authorizeGithubResourceWake(subTask, RESOURCE, {
        event: 'check_suite',
        deliveryId: 'del-ci-1',
        ci: true,
        payload: { sender: { id: 1, type: 'Bot' } },
      }),
    ).toEqual({ allow: true, botSessionId: 'private-bot', automated: true })
  })

  test('worker revalidates actor membership, Bot access, and allowlist before executing queued turn', async () => {
    const subTask = conversations.get('sub-task-2')!
    const job: ResourceTurn = {
      sessionId: 'sub-task-2',
      resourceId: RESOURCE.id,
      messageId: canonicalGithubDeliveryMessageId('sub-task-2', 'del-q-1'),
      summary: 'GitHub pull_request.synchronize.',
      deliveryId: 'del-q-1',
      actorUserId: OWNER_ID,
      botSessionId: 'private-bot',
    }

    expect(await revalidateResourceTurnActor(subTask, RESOURCE, job)).toBe(true)

    // Missing actorUserId on non-automated Bot job fails closed.
    expect(
      await revalidateResourceTurnActor(subTask, RESOURCE, { ...job, actorUserId: undefined }),
    ).toBe(false)

    // Actor removed from integration allowlist while queued is rejected.
    bindingAllowList = ['someone-else']
    expect(await revalidateResourceTurnActor(subTask, RESOURCE, job)).toBe(false)
    bindingAllowList = undefined

    // Actor removed from team while queued is rejected.
    activeMembers.delete(OWNER_ID)
    expect(await revalidateResourceTurnActor(subTask, RESOURCE, job)).toBe(false)
  })

  test('records per-delivery receipts for secondary batch events AND fences resource URLs for Bot batches', async () => {
    const first: ResourceTurn = {
      sessionId: 'sub-task-2',
      resourceId: RESOURCE.id,
      messageId: canonicalGithubDeliveryMessageId('sub-task-2', 'del-batch-1'),
      summary: 'GitHub pull_request.synchronize.',
      deliveryId: 'del-batch-1',
      actorUserId: OWNER_ID,
      botSessionId: 'private-bot',
    }
    const secondary: ResourceTurn = {
      sessionId: 'sub-task-2',
      resourceId: RESOURCE.id,
      messageId: canonicalGithubDeliveryMessageId('sub-task-2', 'del-batch-2'),
      summary: 'GitHub issue_comment.created.',
      deliveryId: 'del-batch-2',
      actorUserId: OWNER_ID,
      botSessionId: 'private-bot',
    }

    await executeResourceBatch([first, secondary])

    expect(executedTurns).toHaveLength(1)
    const turn = executedTurns[0]!
    const rendered = renderAttributedMessage(turn.messageId, turn.renderedText, turn.metadata)
    const [beforeFence] = rendered.split('<github-resource-batch>')

    expect(beforeFence).not.toContain('github.com')
    expect(beforeFence).not.toContain('acme/app')
    expect(rendered).toContain('<github-resource-batch>')

    // BOTH primary AND secondary batch deliveries have receipts so bot-dispatch deduplicates secondary redelivery.
    expect(
      await findAcceptedDelivery({
        provider: 'github',
        deliveryId: 'del-batch-1',
        resourceKey: RESOURCE.key,
        botId: 'private-bot',
      }),
    ).toEqual({ sessionId: 'sub-task-2', commentPosted: true })
    expect(
      await findAcceptedDelivery({
        provider: 'github',
        deliveryId: 'del-batch-2',
        resourceKey: RESOURCE.key,
        botId: 'private-bot',
      }),
    ).toEqual({ sessionId: 'sub-task-2', commentPosted: true })
  })
})
