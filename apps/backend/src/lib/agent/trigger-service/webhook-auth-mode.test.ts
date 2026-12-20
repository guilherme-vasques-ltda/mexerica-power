import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { decryptWebhookSecret } from '@/lib/byos/secrets'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'

const KEY_ENVS = [
  'LINODE_BYOK_ENCRYPTION_KEY',
  'CLOUDFLARE_BYOK_ENCRYPTION_KEY',
  'MEXERICA_WEBHOOK_ENCRYPTION_KEY',
] as const
const savedEnv = Object.fromEntries(KEY_ENVS.map((name) => [name, process.env[name]]))

beforeAll(() => {
  for (const name of KEY_ENVS) delete process.env[name]
  process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY = 'f'.repeat(64)
})

afterAll(() => {
  for (const name of KEY_ENVS) {
    if (savedEnv[name] === undefined) delete process.env[name]
    else process.env[name] = savedEnv[name]
  }
})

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
      updateOne: (
        _filter: unknown,
        update: { $set?: Record<string, unknown>; $unset?: Record<string, unknown> },
      ) => {
        if (name === 'agent_triggers' && stored) {
          const next = { ...stored, ...(update.$set ?? {}) }

          for (const key of Object.keys(update.$unset ?? {})) {
            Reflect.deleteProperty(next, key)
          }
          stored = next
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

describe('webhookAuthMode and webhookSigningSecret in trigger-service', () => {
  test('creates, updates, seals, and audits webhookSigningSecret without exposing it', async () => {
    const firstSecret = 'whsec_stripe_initial_secret'
    const rotatedSecret = 'whsec_stripe_rotated_secret'

    const created = await createTrigger(
      {
        name: 'Stripe hook',
        triggerType: 'webhook',
        targetSessionId: 'sess-1',
        messageTemplate: 'Event {{trigger.event}}',
        webhookAuthMode: 'stripe',
        webhookSigningSecret: firstSecret,
      },
      { userId, teamId, source: 'user', credentialMode: 'all' },
    )

    expect(created.webhookAuthMode).toBe('stripe')
    expect(created.hasWebhookSigningSecret).toBe(true)
    expect('webhookSigningSecret' in created).toBe(false)
    expect(JSON.stringify(created)).not.toContain(firstSecret)
    expect(decryptWebhookSecret(stored!.webhookSigningSecret as never)).toBe(firstSecret)
    expect(history[0]).toMatchObject({
      action: 'created',
      reason: 'webhook_signing_secret_set',
      after: { webhookAuthMode: 'stripe' },
    })
    expect(JSON.stringify(history)).not.toContain(firstSecret)

    const updatedSecret = await updateTrigger(
      (stored!._id as ObjectId).toHexString(),
      { userId, teamId },
      { webhookSigningSecret: rotatedSecret },
    )

    expect(updatedSecret.hasWebhookSigningSecret).toBe(true)
    expect('webhookSigningSecret' in updatedSecret).toBe(false)
    expect(decryptWebhookSecret(stored!.webhookSigningSecret as never)).toBe(rotatedSecret)
    expect(history[1]).toMatchObject({
      action: 'updated',
      reason: 'webhook_signing_secret_updated',
    })
    expect(JSON.stringify(history)).not.toContain(rotatedSecret)

    const switched = await updateTrigger(
      (stored!._id as ObjectId).toHexString(),
      { userId, teamId },
      { webhookAuthMode: 'github' },
    )

    expect(switched.webhookAuthMode).toBe('github')
    expect('hasWebhookSigningSecret' in switched).toBe(false)
    expect(stored!.webhookSigningSecret).toBeUndefined()
    expect(history[2]).toMatchObject({
      action: 'updated',
      reason: 'webhook_signing_secret_cleared',
      before: { webhookAuthMode: 'stripe' },
      after: { webhookAuthMode: 'github' },
    })
  })

  test('prevents downgrading a pinned webhookAuthMode back to auto', async () => {
    await createTrigger(
      {
        name: 'Pinned Stripe',
        triggerType: 'webhook',
        targetSessionId: 'sess-1',
        messageTemplate: 'Run',
        webhookAuthMode: 'stripe',
      },
      { userId, teamId, source: 'user', credentialMode: 'all' },
    )

    await expect(
      updateTrigger(
        (stored!._id as ObjectId).toHexString(),
        { userId, teamId },
        { webhookAuthMode: 'auto' },
      ),
    ).rejects.toMatchObject({ status: 400, code: 'invalid_webhook_auth_mode' })
  })

  test('rejects invalid webhookAuthMode and unsupported webhookSigningSecret combinations', async () => {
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
          name: 'Auto with signing secret',
          triggerType: 'webhook',
          targetSessionId: 'sess-1',
          messageTemplate: 'Run',
          webhookAuthMode: 'auto',
          webhookSigningSecret: 'whsec_test',
        },
        { userId, teamId, source: 'user', credentialMode: 'all' },
      ),
    ).rejects.toMatchObject({ status: 400, code: 'invalid_webhook_signing_secret' })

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
