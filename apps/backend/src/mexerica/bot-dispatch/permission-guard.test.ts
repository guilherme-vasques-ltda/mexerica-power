import { beforeEach, describe, expect, test } from 'bun:test'
import { MongoServerError } from 'mongodb'

import { useDb } from '@/lib/test/doubles/db'

import {
  claimBotDispatchConfirmation,
  claimBotDispatchDelivery,
  markBotDispatchConfirmed,
  markBotDispatchDispatched,
  releaseBotDispatchConfirmation,
  releaseBotDispatchDelivery,
  reserveBotResourceSession,
} from './idempotency'
import { ensureBotWorkSession } from './work-session'

import type { AgentConversation } from '@/lib/agent/db'

const conversations = new Map<string, Record<string, unknown>>()
const authorizations = new Map<string, Record<string, unknown>>()
const deliveries = new Map<string, Record<string, unknown>>()
const sessions = new Map<string, Record<string, unknown>>()

function duplicateKeyError(): MongoServerError {
  return new MongoServerError({ message: 'E11000 duplicate key error', code: 11000 })
}

function matchesDeliveryOr(doc: Record<string, unknown>, clauses: Record<string, unknown>[]) {
  return clauses.some((clause) => {
    if ('confirmationState' in clause) {
      const target = clause.confirmationState

      if (typeof target === 'string') {
        if (doc.confirmationState !== target) return false
      } else if (target && typeof target === 'object' && '$exists' in target) {
        if ((target as { $exists: boolean }).$exists !== (doc.confirmationState !== undefined)) {
          return false
        }
      }
    }
    if ('confirmationLeaseExpiresAt' in clause) {
      const lte = (clause.confirmationLeaseExpiresAt as { $lte: Date }).$lte
      const exp = doc.confirmationLeaseExpiresAt as Date | undefined

      if (!exp || exp.getTime() > lte.getTime()) return false
    }

    return true
  })
}

function matchesDeliveryFilter(doc: Record<string, unknown>, filter: Record<string, unknown>) {
  if (filter.status && typeof filter.status === 'string' && doc.status !== filter.status) {
    return false
  }
  if (filter.leaseToken && doc.leaseToken !== filter.leaseToken) return false
  if (filter.confirmationState && doc.confirmationState !== filter.confirmationState) return false
  if (
    filter.confirmationLeaseToken &&
    doc.confirmationLeaseToken !== filter.confirmationLeaseToken
  ) {
    return false
  }
  if (filter.leaseExpiresAt) {
    const lte = (filter.leaseExpiresAt as { $lte: Date }).$lte
    const exp = doc.leaseExpiresAt as Date | undefined

    if (!exp || exp.getTime() > lte.getTime()) return false
  }
  if (Array.isArray(filter.$or)) {
    return matchesDeliveryOr(doc, filter.$or as Record<string, unknown>[])
  }

  return true
}

function applyUpdate(
  doc: Record<string, unknown>,
  update: { $set?: Record<string, unknown>; $unset?: Record<string, unknown> },
) {
  if (update.$set) Object.assign(doc, update.$set)
  if (update.$unset) {
    for (const k of Object.keys(update.$unset)) Reflect.deleteProperty(doc, k)
  }
}

function matchesConversationFilter(doc: Record<string, unknown>, filter: Record<string, unknown>) {
  if (filter.teamId && doc.teamId !== filter.teamId) return false
  if (filter.userId && doc.userId !== filter.userId) return false
  if (filter.parentSessionId && doc.parentSessionId !== filter.parentSessionId) return false
  if (filter.archivedAt && doc.archivedAt !== undefined) return false
  if (filter['linkedResources.key']) {
    const links = (doc.linkedResources as { key: string }[] | undefined) ?? []

    if (!links.some((entry) => entry.key === filter['linkedResources.key'])) return false
  }

  return true
}

function findMatchingConversations(filter: Record<string, unknown>) {
  return [...conversations.values()].filter((doc) => matchesConversationFilter(doc, filter))
}

function makeAgentConversationsCollection() {
  return {
    find: (filter: Record<string, unknown>) => ({
      limit: () => ({
        toArray: () => Promise.resolve(findMatchingConversations(filter)),
      }),
    }),
    findOne: (filter: { sessionId?: string }) =>
      Promise.resolve(filter.sessionId ? (conversations.get(filter.sessionId) ?? null) : null),
    findOneAndUpdate: (filter: { sessionId?: string }) =>
      Promise.resolve(filter.sessionId ? (conversations.get(filter.sessionId) ?? null) : null),
    updateOne: (filter: { sessionId: string }, update: { $set?: Record<string, unknown> }) => {
      const doc = conversations.get(filter.sessionId)

      if (doc && update.$set) Object.assign(doc, update.$set)

      return Promise.resolve({ matchedCount: doc ? 1 : 0 })
    },
  }
}

useDb({
  db: () => ({
    collection: (name: string) => {
      if (name === 'agent_conversations') return makeAgentConversationsCollection()
      if (name === 'auto_mode_authorizations') {
        return {
          findOne: (filter: { conversationId: string; userId: string }) =>
            Promise.resolve(
              authorizations.get(`${filter.userId}:${filter.conversationId}`) ?? null,
            ),
          updateOne: (
            filter: { conversationId: string; userId: string },
            update: { $setOnInsert?: Record<string, unknown>; $set?: Record<string, unknown> },
            opts?: { upsert?: boolean },
          ) => {
            const key = `${filter.userId}:${filter.conversationId}`
            let doc = authorizations.get(key)

            if (!doc && opts?.upsert) {
              doc = { ...filter, ...update.$setOnInsert }
              authorizations.set(key, doc)
            }
            if (doc && update.$set) Object.assign(doc, update.$set)

            return Promise.resolve()
          },
        }
      }
      if (name === 'mexerica_bot_dispatch_deliveries') {
        return {
          insertOne: (doc: Record<string, unknown> & { _id: string }) => {
            if (deliveries.has(doc._id)) return Promise.reject(duplicateKeyError())
            deliveries.set(doc._id, { ...doc })

            return Promise.resolve({ insertedId: doc._id })
          },
          findOne: (filter: { _id?: string; status?: { $ne?: string } }) => {
            const doc = filter._id ? deliveries.get(filter._id) : undefined

            if (!doc) return Promise.resolve(null)
            if (filter.status?.$ne && doc.status === filter.status.$ne) return Promise.resolve(null)

            return Promise.resolve({ ...doc })
          },
          findOneAndUpdate: (
            filter: Record<string, unknown> & { _id: string },
            update: { $set?: Record<string, unknown>; $unset?: Record<string, unknown> },
          ) => {
            const doc = deliveries.get(filter._id)

            if (!doc || !matchesDeliveryFilter(doc, filter)) return Promise.resolve(null)
            applyUpdate(doc, update)

            return Promise.resolve({ ...doc })
          },
          updateOne: (
            filter: Record<string, unknown> & { _id: string },
            update: { $set?: Record<string, unknown>; $unset?: Record<string, unknown> },
          ) => {
            const doc = deliveries.get(filter._id)

            if (!doc || !matchesDeliveryFilter(doc, filter)) {
              return Promise.resolve({ matchedCount: 0 })
            }
            applyUpdate(doc, update)

            return Promise.resolve({ matchedCount: 1 })
          },
          deleteOne: (filter: Record<string, unknown> & { _id: string }) => {
            const doc = deliveries.get(filter._id)

            if (doc && matchesDeliveryFilter(doc, filter)) {
              deliveries.delete(filter._id)

              return Promise.resolve({ deletedCount: 1 })
            }

            return Promise.resolve({ deletedCount: 0 })
          },
        }
      }
      if (name === 'mexerica_bot_dispatch_sessions') {
        return {
          findOneAndUpdate: (
            filter: { _id: string },
            update: { $setOnInsert?: Record<string, unknown> },
            opts?: { upsert?: boolean },
          ) => {
            let doc = sessions.get(filter._id)

            if (!doc && opts?.upsert && update.$setOnInsert) {
              doc = { ...update.$setOnInsert }
              sessions.set(filter._id, doc)
            }

            return Promise.resolve(doc ? { ...doc } : null)
          },
        }
      }

      return { findOne: () => Promise.resolve(null), updateOne: () => Promise.resolve() }
    },
  }),
})

const { getSessionBypass, setSessionBypass } = await import('@/lib/agent/auto-mode/store')

beforeEach(() => {
  conversations.clear()
  authorizations.clear()
  deliveries.clear()
  sessions.clear()
})

describe('Full Access suppression for webhook-dispatched sessions', () => {
  test('never inherits Full Access from a Full-Access parent Bot onto webhook child or grandchild tasks', async () => {
    conversations.set('bot-1', {
      sessionId: 'bot-1',
      userId: 'owner-1',
      teamId: 'team-1',
      avatar: '05-rembrandt',
    })
    conversations.set('webhook-child', {
      sessionId: 'webhook-child',
      userId: 'owner-1',
      teamId: 'team-1',
      parentSessionId: 'bot-1',
      webhookDispatched: true,
      metadata: { source: 'webhook' },
    })
    conversations.set('webhook-grandchild', {
      sessionId: 'webhook-grandchild',
      userId: 'owner-1',
      teamId: 'team-1',
      parentSessionId: 'webhook-child',
      metadata: { source: 'agent.thread' },
    })
    conversations.set('interactive-child', {
      sessionId: 'interactive-child',
      userId: 'owner-1',
      teamId: 'team-1',
      parentSessionId: 'bot-1',
      metadata: { source: 'app' },
    })

    await setSessionBypass('bot-1', 'owner-1', true)

    expect(await getSessionBypass('bot-1', 'owner-1')).toBe(true)
    expect(await getSessionBypass('interactive-child', 'owner-1')).toBe(true)
    expect(await getSessionBypass('webhook-child', 'owner-1')).toBe(false)
    expect(await getSessionBypass('webhook-grandchild', 'owner-1')).toBe(false)
  })
})

describe('lease-token delivery recovery, confirmation reservation & existing session reuse', () => {
  test('enforces leaseToken ownership across expired lease takeover and atomic confirmation claims', async () => {
    const key = {
      provider: 'github' as const,
      deliveryId: 'del-crash',
      resourceKey: 'github/1/2/3',
      botId: 'bot-1',
      teamId: 'team-1',
      ownerId: 'owner-1',
    }
    const t0 = new Date('2026-12-16T10:00:00Z')
    const t1 = new Date('2026-12-16T10:00:30Z')
    const tExpired = new Date('2026-12-16T10:03:00Z')

    const first = await claimBotDispatchDelivery(key, t0)

    expect(first.kind).toBe('claimed')
    const staleToken = first.kind === 'claimed' ? first.leaseToken : ''

    expect(await claimBotDispatchDelivery(key, t1)).toEqual({ kind: 'in_flight' })

    const reclaimed = await claimBotDispatchDelivery(key, tExpired)

    expect(reclaimed.kind).toBe('claimed')
    const activeToken = reclaimed.kind === 'claimed' ? reclaimed.leaseToken : ''

    expect(activeToken).not.toBe(staleToken)

    // Stale worker cannot release or clobber the successor's reclaimed lease.
    await releaseBotDispatchDelivery(key, staleToken)
    expect(await markBotDispatchDispatched(key, 'stale-session', staleToken)).toBe(false)
    expect(await markBotDispatchDispatched(key, 'work-99', activeToken)).toBe(true)

    expect(await claimBotDispatchDelivery(key, tExpired)).toEqual({
      kind: 'already_dispatched',
      sessionId: 'work-99',
      commentPosted: false,
    })

    // Concurrent confirmation claims allow only one worker to post.
    const [c1, c2] = await Promise.all([
      claimBotDispatchConfirmation(key, tExpired),
      claimBotDispatchConfirmation(key, tExpired),
    ])

    expect([c1.kind, c2.kind].sort((a, b) => a.localeCompare(b))).toEqual(['claimed', 'skip'])
    const cToken = c1.kind === 'claimed' ? c1.leaseToken : ''

    // Release on failure lets a subsequent retry claim confirmation again.
    await releaseBotDispatchConfirmation(key, cToken)
    const retryClaim = await claimBotDispatchConfirmation(key, tExpired)

    expect(retryClaim.kind).toBe('claimed')
    if (retryClaim.kind === 'claimed') {
      await markBotDispatchConfirmed(key, retryClaim.leaseToken, 'gh-comment-99')
    }

    expect(await claimBotDispatchConfirmation(key, tExpired)).toEqual({ kind: 'skip' })
    expect(await claimBotDispatchDelivery(key, tExpired)).toEqual({
      kind: 'already_dispatched',
      sessionId: 'work-99',
      commentPosted: true,
    })
  })

  test('atomic session reservation converges concurrent deliveries and adopts existing active linked session', async () => {
    const [first, second] = await Promise.all([
      reserveBotResourceSession({
        teamId: 'team-1',
        ownerId: 'owner-1',
        botId: 'bot-1',
        resourceKey: 'github/1/2/3',
        candidateSessionId: 'sess-A',
      }),
      reserveBotResourceSession({
        teamId: 'team-1',
        ownerId: 'owner-1',
        botId: 'bot-1',
        resourceKey: 'github/1/2/3',
        candidateSessionId: 'sess-B',
      }),
    ])

    expect(first).toBe('sess-A')
    expect(second).toBe('sess-A')

    // Pre-existing active linked session for another resource is reused instead of spawning a duplicate UUID.
    conversations.set('pre-existing-work', {
      sessionId: 'pre-existing-work',
      userId: 'owner-1',
      teamId: 'team-1',
      parentSessionId: 'bot-1',
      linkedResources: [{ id: 'r1', key: 'github/1/2/99', provider: 'github', integrationId: '1' }],
    })
    const bot = {
      sessionId: 'bot-1',
      userId: 'owner-1',
      teamId: 'team-1',
      title: 'QA Bot',
      avatar: '05-rembrandt',
      agentRuntime: 'claude-code',
      firstMessage: '',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
    } as AgentConversation
    const adopted = await ensureBotWorkSession(
      bot,
      {
        key: 'github/1/2/99',
        provider: 'github',
        integrationId: '1',
        resourceId: '2/99',
        repository: 'acme/app',
        number: 99,
        title: 'Existing PR',
        state: 'open',
        url: 'https://github.com/acme/app/pull/99',
      },
      'acme/app#99',
      'prompt',
    )

    expect(adopted?.sessionId).toBe('pre-existing-work')
  })
})
