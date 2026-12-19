import { beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useAuthMiddleware } from '@/lib/test/doubles/auth-middleware'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'

import type { AuthVariables } from '@/middleware/auth'

const TEAM = new ObjectId().toHexString()
const ADMIN = 'admin-user'

type Doc = Record<string, unknown>

const mappings = new Map<string, Doc>()
const conversations = new Map<string, Doc>()
const messages: Doc[] = []
const reconcileJobs = new Map<string, Doc>()
const locks = new Map<string, { _id: string; owner: string; until: Date }>()
let nextLockAcquireError: Error | null = null

const mappingKey = (workspaceId: string, channelId: string) => `${workspaceId}:${channelId}`

const matchesMapping = (doc: Doc, filter: Doc): boolean => {
  if (filter.slackWorkspaceId !== undefined && doc.slackWorkspaceId !== filter.slackWorkspaceId) {
    return false
  }
  if (filter.slackChannelId !== undefined && doc.slackChannelId !== filter.slackChannelId) {
    return false
  }
  if (filter.teamId !== undefined && doc.teamId !== filter.teamId) return false
  if (filter.externalChatId !== undefined) {
    if (
      typeof filter.externalChatId === 'object' &&
      filter.externalChatId !== null &&
      '$exists' in filter.externalChatId
    ) {
      const wantExists = (filter.externalChatId as { $exists: boolean }).$exists

      if (Boolean(doc.externalChatId) !== wantExists) return false
    } else if (doc.externalChatId !== filter.externalChatId) {
      return false
    }
  }

  return true
}

const sharedDbHandle = {}

useDb({
  db: () => ({
    collection: (name: string) => {
      if (name === 'slack_channel_mappings') {
        return {
          findOne: (filter: Doc) => {
            for (const doc of mappings.values()) {
              if (matchesMapping(doc, filter)) return Promise.resolve({ ...doc })
            }

            return Promise.resolve(null)
          },
          findOneAndDelete: (filter: Doc) => {
            for (const [key, doc] of mappings.entries()) {
              if (matchesMapping(doc, filter)) {
                mappings.delete(key)

                return Promise.resolve({ ...doc })
              }
            }

            return Promise.resolve(null)
          },
        }
      }
      if (name === 'agent_conversations') {
        return {
          deleteOne: (filter: Doc) => {
            const sid = filter.sessionId as string
            const doc = conversations.get(sid)

            if (doc && (!filter.external || doc.external === filter.external)) {
              conversations.delete(sid)

              return Promise.resolve({ deletedCount: 1 })
            }

            return Promise.resolve({ deletedCount: 0 })
          },
        }
      }
      if (name === 'agent_messages') {
        return {
          deleteMany: (filter: Doc) => {
            let deletedCount = 0

            for (let i = messages.length - 1; i >= 0; i -= 1) {
              if (messages[i]?.sessionId === filter.sessionId) {
                messages.splice(i, 1)
                deletedCount += 1
              }
            }

            return Promise.resolve({ deletedCount })
          },
        }
      }
      if (name === 'mexerica_slack_decision_reconcile_jobs') {
        return {
          deleteMany: (filter: Doc) => {
            let deletedCount = 0

            for (const [key, job] of reconcileJobs.entries()) {
              if (job.sessionId === filter.sessionId) {
                reconcileJobs.delete(key)
                deletedCount += 1
              }
            }

            return Promise.resolve({ deletedCount })
          },
        }
      }
      if (name === 'mexerica_slack_decision_card_locks') {
        return {
          db: sharedDbHandle,
          createIndex: () => Promise.resolve('until_1'),
          updateOne: (filter: Doc, update: Doc) => {
            const id = filter._id as string
            const set = update.$set as { owner?: string; until: Date }

            if (filter.$or) {
              if (nextLockAcquireError) {
                const err = nextLockAcquireError

                nextLockAcquireError = null

                return Promise.reject(err)
              }
              locks.set(id, { _id: id, owner: set.owner ?? '', until: set.until })

              return Promise.resolve({ matchedCount: 0, upsertedCount: 1 })
            }
            const existing = locks.get(id)

            if (existing && existing.owner === filter.owner) {
              locks.set(id, { _id: id, owner: existing.owner, until: set.until })

              return Promise.resolve({ matchedCount: 1 })
            }

            return Promise.resolve({ matchedCount: 0 })
          },
          deleteOne: (filter: Doc) => {
            const existing = locks.get(filter._id as string)

            if (existing && existing.owner === filter.owner) {
              locks.delete(filter._id as string)

              return Promise.resolve({ deletedCount: 1 })
            }

            return Promise.resolve({ deletedCount: 0 })
          },
        }
      }

      return {}
    },
  }),
})
useAuthMiddleware({
  requireAuth: async (c, next) => {
    c.set('userId', ADMIN)
    await next()
  },
})
useIdentity({
  getTeamMembership: (userId, teamId) =>
    Promise.resolve(
      teamId === TEAM && userId === ADMIN ? ({ role: 'ADMINISTRATOR' } as never) : null,
    ),
})

const { registerSlackMappingRoutes } = await import('./mappings')
const app = new Hono<{ Variables: AuthVariables }>()

registerSlackMappingRoutes(app)
app.onError(errorHandler)

beforeEach(() => {
  mappings.clear()
  conversations.clear()
  messages.length = 0
  reconcileJobs.clear()
  locks.clear()
  nextLockAcquireError = null
})

describe('DELETE /mappings/:workspaceId/:channelId atomic disconnect', () => {
  test('keeps mapping, conversation, messages, and reconcile jobs intact on WriteConflict (112) so retry cleans everything', async () => {
    const chatId = 'ext-chat-wc-1'

    mappings.set(mappingKey('T1', 'C1'), {
      slackWorkspaceId: 'T1',
      slackChannelId: 'C1',
      teamId: TEAM,
      enabled: true,
      externalChatId: chatId,
    })
    conversations.set(chatId, { sessionId: chatId, external: 'slack', teamId: TEAM })
    messages.push({ sessionId: chatId, text: 'hello from slack' })
    reconcileJobs.set('T1:C1:1.1:req-1', { sessionId: chatId, requestId: 'req-1' })

    nextLockAcquireError = Object.assign(new Error('WriteConflict'), {
      code: 112,
      codeName: 'WriteConflict',
      errorLabels: ['TransientTransactionError'],
    })

    const first = await app.request(`/mappings/T1/C1?teamId=${TEAM}`, { method: 'DELETE' })

    expect(first.status).toBe(503)
    expect(mappings.size).toBe(1)
    expect(conversations.size).toBe(1)
    expect(messages).toHaveLength(1)
    expect(reconcileJobs.size).toBe(1)

    const retry = await app.request(`/mappings/T1/C1?teamId=${TEAM}`, { method: 'DELETE' })

    expect(retry.status).toBe(200)
    expect(await retry.json()).toEqual({ ok: true, deleted: true })
    expect(mappings.size).toBe(0)
    expect(conversations.size).toBe(0)
    expect(messages).toHaveLength(0)
    expect(reconcileJobs.size).toBe(0)

    const again = await app.request(`/mappings/T1/C1?teamId=${TEAM}`, { method: 'DELETE' })

    expect(again.status).toBe(200)
    expect(await again.json()).toEqual({ ok: true, deleted: false })
  })

  test('deletes disabled channel mappings along with their external chat and reconcile jobs', async () => {
    const chatId = 'ext-chat-disabled-2'

    mappings.set(mappingKey('T1', 'C2'), {
      slackWorkspaceId: 'T1',
      slackChannelId: 'C2',
      teamId: TEAM,
      enabled: false,
      externalChatId: chatId,
    })
    conversations.set(chatId, { sessionId: chatId, external: 'slack', teamId: TEAM })
    messages.push({ sessionId: chatId, text: 'disabled channel message' })
    reconcileJobs.set('T1:C2:2.2:req-2', { sessionId: chatId, requestId: 'req-2' })

    const res = await app.request(`/mappings/T1/C2?teamId=${TEAM}`, { method: 'DELETE' })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, deleted: true })
    expect(mappings.size).toBe(0)
    expect(conversations.size).toBe(0)
    expect(messages).toHaveLength(0)
    expect(reconcileJobs.size).toBe(0)
  })
})
