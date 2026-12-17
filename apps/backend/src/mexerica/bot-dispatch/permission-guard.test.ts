import { beforeEach, describe, expect, test } from 'bun:test'
import { MongoServerError } from 'mongodb'

import { useDb } from '@/lib/test/doubles/db'

import {
  claimBotDispatchDelivery,
  markBotDispatchConfirmed,
  markBotDispatchDispatched,
  reserveBotResourceSession,
} from './idempotency'

const conversations = new Map<string, Record<string, unknown>>()
const authorizations = new Map<string, Record<string, unknown>>()
const deliveries = new Map<string, Record<string, unknown>>()
const sessions = new Map<string, Record<string, unknown>>()

function duplicateKeyError(): MongoServerError {
  return new MongoServerError({ message: 'E11000 duplicate key error', code: 11000 })
}

useDb({
  db: () => ({
    collection: (name: string) => {
      if (name === 'agent_conversations') {
        return {
          findOne: (filter: { sessionId?: string }) =>
            Promise.resolve(
              filter.sessionId ? (conversations.get(filter.sessionId) ?? null) : null,
            ),
          updateOne: (
            filter: { sessionId: string },
            update: { $set?: Record<string, unknown> },
          ) => {
            const doc = conversations.get(filter.sessionId)

            if (doc && update.$set) Object.assign(doc, update.$set)

            return Promise.resolve({ matchedCount: doc ? 1 : 0 })
          },
        }
      }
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
          findOne: (filter: { _id?: string }) =>
            Promise.resolve(filter._id ? (deliveries.get(filter._id) ?? null) : null),
          findOneAndUpdate: (
            filter: { _id: string; status?: string; leaseExpiresAt?: { $lte: Date } },
            update: { $set?: Record<string, unknown> },
          ) => {
            const doc = deliveries.get(filter._id)

            if (!doc) return Promise.resolve(null)
            if (filter.status && doc.status !== filter.status) return Promise.resolve(null)
            const exp = doc.leaseExpiresAt as Date | undefined

            if (
              filter.leaseExpiresAt &&
              (!exp || exp.getTime() > filter.leaseExpiresAt.$lte.getTime())
            ) {
              return Promise.resolve(null)
            }
            if (update.$set) Object.assign(doc, update.$set)

            return Promise.resolve({ ...doc })
          },
          updateOne: (
            filter: { _id: string },
            update: { $set?: Record<string, unknown>; $unset?: Record<string, unknown> },
          ) => {
            const doc = deliveries.get(filter._id)

            if (doc) {
              if (update.$set) Object.assign(doc, update.$set)
              if (update.$unset) {
                for (const k of Object.keys(update.$unset)) Reflect.deleteProperty(doc, k)
              }
            }

            return Promise.resolve({ matchedCount: doc ? 1 : 0 })
          },
          deleteOne: (filter: { _id: string; status?: string }) => {
            const doc = deliveries.get(filter._id)

            if (doc && (!filter.status || doc.status === filter.status)) {
              deliveries.delete(filter._id)
            }

            return Promise.resolve({ deletedCount: 1 })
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

describe('lease-based delivery recovery & atomic session reservation', () => {
  test('recovers an expired pending lease instead of locking delivery for 30 days', async () => {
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

    expect(await claimBotDispatchDelivery(key, t0)).toEqual({ kind: 'claimed' })
    // Live lease reports in_flight so concurrent replica returns 503 for retry.
    expect(await claimBotDispatchDelivery(key, t1)).toEqual({ kind: 'in_flight' })
    // Expired lease is reclaimed cleanly after crash.
    expect(await claimBotDispatchDelivery(key, tExpired)).toEqual({ kind: 'claimed' })

    await markBotDispatchDispatched(key, 'work-99')
    expect(await claimBotDispatchDelivery(key, tExpired)).toEqual({
      kind: 'already_dispatched',
      sessionId: 'work-99',
      commentPosted: false,
    })

    await markBotDispatchConfirmed(key, 'gh-comment-99')
    expect(await claimBotDispatchDelivery(key, tExpired)).toEqual({
      kind: 'already_dispatched',
      sessionId: 'work-99',
      commentPosted: true,
    })
  })

  test('atomic session reservation converges concurrent deliveries onto one sessionId', async () => {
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
  })
})
