import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'

const userId = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const triggerId = new ObjectId()
let stored: Record<string, unknown> | null = null
const history: Record<string, unknown>[] = []

useIdentity({ getTeamMembership: () => Promise.resolve({ role: 'ADMINISTRATOR' }) })
useAgentDb({ getConversationBySessionId: () => Promise.resolve({ userId, teamId }) })
useDb({
  withTransaction: (body: (session: never) => Promise<void>) => body({} as never),
  db: () => ({
    collection: (name: string) => ({
      insertOne: (doc: Record<string, unknown>) => {
        if (name === 'agent_triggers') stored = doc
        else history.push(doc)

        return Promise.resolve({ insertedId: triggerId })
      },
      countDocuments: () => Promise.resolve(0),
      findOne: () => {
        if (name === 'agent_conversations') return Promise.resolve({ userId, teamId })
        if (name === 'agent_triggers') return Promise.resolve(stored)

        return Promise.resolve(null)
      },
      updateOne: (_filter: unknown, update: { $set?: Record<string, unknown> }) => {
        if (name === 'agent_triggers' && stored && update.$set) {
          stored = { ...stored, ...update.$set }
        }

        return Promise.resolve({ matchedCount: 1, modifiedCount: 1 })
      },
    }),
  }),
})

const { createTrigger } = await import('./create')
const { updateTrigger } = await import('./update')

beforeEach(() => {
  stored = null
  history.length = 0
})

describe('webhookAuthMode in trigger-service', () => {
  test('creates, updates, and records webhookAuthMode in trigger history', async () => {
    const created = await createTrigger(
      {
        name: 'Stripe hook',
        triggerType: 'webhook',
        targetSessionId: 'sess-1',
        messageTemplate: 'Event {{trigger.event}}',
        webhookAuthMode: 'stripe',
      },
      { userId, teamId, source: 'user', credentialMode: 'all' },
    )

    expect(created.webhookAuthMode).toBe('stripe')
    expect(history[0]).toMatchObject({
      action: 'created',
      after: { webhookAuthMode: 'stripe' },
    })

    const updated = await updateTrigger(
      (stored!._id as ObjectId).toHexString(),
      { userId, teamId },
      { webhookAuthMode: 'github' },
    )

    expect(updated.webhookAuthMode).toBe('github')
    expect(history[1]).toMatchObject({
      action: 'updated',
      before: { webhookAuthMode: 'stripe' },
      after: { webhookAuthMode: 'github' },
    })
  })

  test('rejects webhookAuthMode on non-webhook triggers and invalid modes', async () => {
    await expect(
      createTrigger(
        {
          name: 'Cron job',
          triggerType: 'cron',
          cronExpression: '0 9 * * *',
          targetSessionId: 'sess-1',
          messageTemplate: 'Run',
          webhookAuthMode: 'github',
        },
        { userId, teamId, source: 'user', credentialMode: 'all' },
      ),
    ).rejects.toMatchObject({ status: 400, code: 'invalid_webhook_auth_mode' })

    await expect(
      createTrigger(
        {
          name: 'Bad mode',
          triggerType: 'webhook',
          targetSessionId: 'sess-1',
          messageTemplate: 'Run',
          webhookAuthMode: 'unknown-provider' as never,
        },
        { userId, teamId, source: 'user', credentialMode: 'all' },
      ),
    ).rejects.toMatchObject({ status: 400, code: 'invalid_webhook_auth_mode' })
  })
})
