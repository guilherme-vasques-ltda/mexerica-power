import { beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { serializeTrigger } from '@/lib/agent/trigger-service/shared'
import { AppError, errorHandler } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'
import { useTriggerExecutor } from '@/lib/test/doubles/trigger-executor'
import { useTriggerScheduler } from '@/lib/test/doubles/trigger-scheduler'

import {
  buildLastWebhookDelivery,
  DEFAULT_RECORD_TIMEOUT_MS,
  deliveryOutcomeStatus,
  recordWebhookDelivery,
} from './webhook-delivery-status'

import type { LastWebhookDelivery, LastWebhookDeliveryInput } from './webhook-delivery-status'
import type { AgentTrigger } from '@/lib/agent/trigger-db'

const SECRET = 'c'.repeat(64)
let stored: AgentTrigger | null = null
let lastRunAt: Date | undefined
let refusal: Error | undefined
let queueUp = true
let updateOneOverride: (() => Promise<unknown>) | undefined
const held: unknown[] = []
const recordedUpdates: { filter: unknown; update: unknown }[] = []

useDb({
  db: () => ({
    collection: () => ({
      findOne: () => Promise.resolve(stored),
      updateOne: (filter: unknown, update: Record<string, unknown>) => {
        if ('$pop' in update) {
          held.pop()

          return Promise.resolve({})
        }
        recordedUpdates.push({ filter, update })

        return updateOneOverride ? updateOneOverride() : Promise.resolve({})
      },
      findOneAndUpdate: (
        filter: { $or?: [unknown, { lastRunAt: { $lte: Date } }] },
        update: { $push?: { heldDeliveries: { $each: unknown[] } } },
      ) => {
        if (update.$push) {
          const before = [...held]

          held.push(...update.$push.heldDeliveries.$each)

          return Promise.resolve({ heldDeliveries: before })
        }
        const cutoff = filter.$or![1].lastRunAt.$lte

        if (lastRunAt && lastRunAt > cutoff) return Promise.resolve(null)
        lastRunAt = new Date()

        return Promise.resolve({ ...stored, heldDeliveries: held.splice(0) })
      },
    }),
  }),
})
useTriggerScheduler({
  enqueueHeldFlush: () => Promise.resolve(queueUp),
})
useTriggerExecutor({
  fireTrigger: () => {
    if (refusal) return Promise.reject(refusal)

    return Promise.resolve({ sessionId: 'session-1', run: Promise.race([]) })
  },
  executeTrigger: () => {
    if (refusal) return Promise.reject(refusal)

    return Promise.resolve('session-1')
  },
})

const { webhooksRoutes } = await import('@/routes/webhooks')
const app = new Hono().onError(errorHandler).route('/', webhooksRoutes)

function webhook(overrides: Partial<AgentTrigger> = {}): AgentTrigger {
  return {
    _id: new ObjectId(),
    userId: 'owner',
    teamId: 'team-1',
    name: 'alert',
    triggerType: 'webhook',
    messageTemplate: 'Look at {{payload}}',
    webhookSecret: SECRET,
    enabled: true,
    targetSessionId: 'bound-session',
    createdAt: new Date('2026-12-01T00:00:00Z'),
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    ...overrides,
  }
}

function lastWritten(): LastWebhookDelivery | undefined {
  const latest = recordedUpdates.at(-1)?.update as
    { $set?: { lastWebhookDelivery?: LastWebhookDelivery } } | undefined

  return latest?.$set?.lastWebhookDelivery
}

beforeEach(() => {
  stored = null
  lastRunAt = undefined
  refusal = undefined
  queueUp = true
  updateOneOverride = undefined
  held.length = 0
  recordedUpdates.length = 0
})

describe('buildLastWebhookDelivery', () => {
  test('keeps only allowed fields and strips payloads, headers, and secrets', () => {
    const at = new Date('2026-12-16T12:00:00Z')
    const dirty = {
      status: 'filtered',
      reason: 'field_missing',
      filterPath: 'event.type',
      payload: { sensitive: 'token' },
      headers: { authorization: 'Bearer secret' },
      secret: 'top-secret',
    } as unknown as LastWebhookDeliveryInput

    const built = buildLastWebhookDelivery(dirty, at)

    expect(built).toEqual({
      status: 'filtered',
      reason: 'field_missing',
      filterPath: 'event.type',
      at,
    })
    expect(Object.keys(built).sort((a, b) => a.localeCompare(b))).toEqual([
      'at',
      'filterPath',
      'reason',
      'status',
    ])
  })

  test('omits empty filterPath and unknown reason values', () => {
    const at = new Date('2026-12-16T12:00:00Z')
    const built = buildLastWebhookDelivery(
      {
        status: 'fired',
        reason: 'not_a_real_reason' as unknown as LastWebhookDeliveryInput['reason'],
        filterPath: '',
      },
      at,
    )

    expect(built).toEqual({ status: 'fired', at })
  })
})

describe('deliveryOutcomeStatus', () => {
  test('maps every DeliveryOutcome kind cleanly', () => {
    expect(deliveryOutcomeStatus({ kind: 'fired' })).toEqual({ status: 'fired' })
    expect(deliveryOutcomeStatus({ kind: 'fired' }, { invalidJson: true })).toEqual({
      status: 'fired',
      reason: 'invalid_json',
    })
    expect(deliveryOutcomeStatus({ kind: 'held', firesInSeconds: 60 })).toEqual({
      status: 'held',
    })
    expect(
      deliveryOutcomeStatus({ kind: 'held', firesInSeconds: 60 }, { invalidJson: true }),
    ).toEqual({
      status: 'held',
      reason: 'invalid_json',
    })
    expect(
      deliveryOutcomeStatus({ kind: 'paused', reason: 'trigger_target_session_archived' }),
    ).toEqual({ status: 'paused', reason: 'paused' })
    expect(
      deliveryOutcomeStatus({ kind: 'retry', reason: 'rate_limited', retryAfterSeconds: 30 }),
    ).toEqual({ status: 'failed', reason: 'rate_limited' })
    expect(
      deliveryOutcomeStatus({
        kind: 'retry',
        reason: 'conversation_queue_unavailable',
        retryAfterSeconds: 30,
      }),
    ).toEqual({ status: 'failed', reason: 'unavailable' })
  })
})

describe('recordWebhookDelivery', () => {
  test('writes strict lastWebhookDelivery with monotonic filter, safe maxTimeMS (never timeoutMS), and ignores undefined triggerId', async () => {
    const writes: unknown[] = []
    const at = new Date('2026-12-16T12:00:00Z')
    const id = new ObjectId()
    const deps = {
      triggers: {
        updateOne: (filter: unknown, update: unknown, options?: unknown) => {
          writes.push({ filter, update, options })

          return Promise.resolve({} as never)
        },
      },
      now: () => at,
    }

    await recordWebhookDelivery(undefined, { status: 'fired' }, deps)
    expect(writes).toHaveLength(0)

    await recordWebhookDelivery(id, { status: 'held' }, deps)
    expect(writes).toEqual([
      {
        filter: {
          _id: id,
          $or: [
            { 'lastWebhookDelivery.at': { $exists: false } },
            { 'lastWebhookDelivery.at': { $lt: at } },
          ],
        },
        update: { $set: { lastWebhookDelivery: { status: 'held', at } } },
        options: { maxTimeMS: DEFAULT_RECORD_TIMEOUT_MS },
      },
    ])
  })

  test('monotonic $lt filter prevents older and equal-timestamp delayed writes from overwriting state', async () => {
    const id = new ObjectId()
    let current: LastWebhookDelivery | undefined
    const deps = {
      triggers: {
        updateOne: (
          filter: {
            $or?: [
              { 'lastWebhookDelivery.at': { $exists: boolean } },
              { 'lastWebhookDelivery.at': { $lt: Date } },
            ]
          },
          update: { $set: { lastWebhookDelivery: LastWebhookDelivery } },
        ) => {
          const cutoff = filter.$or?.[1]['lastWebhookDelivery.at'].$lt
          const matches = current === undefined || (cutoff !== undefined && current.at < cutoff)

          if (matches) current = update.$set.lastWebhookDelivery

          return Promise.resolve({ modifiedCount: matches ? 1 : 0 } as never)
        },
      },
      now: () => new Date('2026-12-16T12:00:00Z'),
    }

    const t1 = new Date('2026-12-16T12:00:01Z')
    const t2 = new Date('2026-12-16T12:00:05Z')
    const t3 = new Date('2026-12-16T12:00:10Z')

    await recordWebhookDelivery(id, { status: 'fired', at: t2 }, deps)
    expect(current).toEqual({ status: 'fired', at: t2 })

    // Delayed earlier delivery must not overwrite t2.
    await recordWebhookDelivery(id, { status: 'failed', reason: 'unavailable', at: t1 }, deps)
    expect(current).toEqual({ status: 'fired', at: t2 })

    // Equal-timestamp tie must preserve the already recorded diagnostic.
    await recordWebhookDelivery(
      id,
      { status: 'filtered', reason: 'field_missing', filterPath: 'event.type', at: t2 },
      deps,
    )
    expect(current).toEqual({ status: 'fired', at: t2 })

    // Strictly newer delivery updates normally.
    await recordWebhookDelivery(id, { status: 'held', at: t3 }, deps)
    expect(current).toEqual({ status: 'held', at: t3 })
  })

  test('passes maxTimeMS (never timeoutMS), bounds wait via Promise.race, and avoids unhandled rejections on late failure', async () => {
    const id = new ObjectId()
    const seenOptions: (Record<string, unknown> | undefined)[] = []
    let rejectLate: ((err: Error) => void) | undefined
    const deps = {
      triggers: {
        updateOne: (_filter: unknown, _update: unknown, options?: Record<string, unknown>) => {
          seenOptions.push(options)

          return new Promise<never>((_resolve, reject) => {
            rejectLate = reject
          })
        },
      },
      now: () => new Date('2026-12-16T12:00:00Z'),
      timeoutMs: 25,
    }

    const started = Date.now()

    await recordWebhookDelivery(id, { status: 'fired' }, deps)
    const elapsed = Date.now() - started

    expect(seenOptions).toEqual([{ maxTimeMS: 25 }])
    expect(seenOptions[0] && 'timeoutMS' in seenOptions[0]).toBe(false)
    expect(elapsed).toBeLessThan(200)
    // Late rejection after the deadline won must be caught internally with no unhandled rejection.
    rejectLate?.(new Error('late mongo failure'))
    await Promise.resolve()
  })

  test('swallows storage failures so diagnostics never disrupt webhook handling', async () => {
    const id = new ObjectId()
    const deps = {
      triggers: {
        updateOne: () => Promise.reject(new Error('db unavailable')),
      },
      now: () => new Date('2026-12-16T12:00:00Z'),
    }

    await expect(recordWebhookDelivery(id, { status: 'fired' }, deps)).resolves.toBeUndefined()
  })
})

describe('serializeTrigger with lastWebhookDelivery', () => {
  test('exposes lastWebhookDelivery when present and omits it when absent', () => {
    const at = new Date('2026-12-16T12:00:00Z')
    const withoutDelivery = serializeTrigger(webhook())

    expect(withoutDelivery.lastWebhookDelivery).toBeUndefined()
    expect('webhookSecret' in withoutDelivery).toBe(false)

    const withDelivery = serializeTrigger(
      webhook({
        lastWebhookDelivery: {
          status: 'filtered',
          reason: 'field_missing',
          filterPath: 'event.type',
          at,
        },
      }),
    )

    expect(withDelivery.lastWebhookDelivery).toEqual({
      status: 'filtered',
      reason: 'field_missing',
      filterPath: 'event.type',
      at,
    })
    expect('webhookSecret' in withDelivery).toBe(false)
  })
})

describe('POST /webhooks/:triggerId delivery diagnostics', () => {
  test('does not record anything for 404 unknown or non-webhook triggers', async () => {
    expect((await app.request('/not-an-id', { method: 'POST' })).status).toBe(404)
    expect((await app.request(`/${new ObjectId().toHexString()}`, { method: 'POST' })).status).toBe(
      404,
    )

    stored = webhook({ triggerType: 'cron' })
    expect((await app.request(`/${stored._id!.toHexString()}`, { method: 'POST' })).status).toBe(
      404,
    )
    expect(recordedUpdates).toHaveLength(0)
  })

  test('does not write anything on 401 invalid_secret and preserves previous diagnostics', async () => {
    const previous: LastWebhookDelivery = {
      status: 'fired',
      at: new Date('2026-12-16T11:00:00Z'),
    }
    const enabledTrigger = webhook({ lastWebhookDelivery: previous })

    stored = enabledTrigger
    const wrongSecret = await app.request(`/${enabledTrigger._id!.toHexString()}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Webhook-Secret': 'wrong-secret-value-12345',
      },
      body: JSON.stringify({ secretBody: 'body-leak-check' }),
    })

    expect(wrongSecret.status).toBe(401)

    const missingSecret = await app.request(`/${enabledTrigger._id!.toHexString()}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })

    expect(missingSecret.status).toBe(401)

    const disabledTrigger = webhook({ enabled: false, lastWebhookDelivery: previous })

    stored = disabledTrigger
    const disabledUnauth = await app.request(`/${disabledTrigger._id!.toHexString()}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Webhook-Secret': 'wrong' },
      body: JSON.stringify({}),
    })

    expect(disabledUnauth.status).toBe(401)
    expect(recordedUpdates).toHaveLength(0)
    expect(enabledTrigger.lastWebhookDelivery).toEqual(previous)
    expect(disabledTrigger.lastWebhookDelivery).toEqual(previous)
  })

  test('slow or stalled Mongo diagnostic write preserves webhook response status and latency', async () => {
    const trigger = webhook()

    stored = trigger
    updateOneOverride = () =>
      new Promise<never>(() => {
        /* intentionally stalled */
      })

    const started = Date.now()
    const res = await app.request(`/${trigger._id!.toHexString()}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Webhook-Secret': SECRET },
      body: JSON.stringify({ ok: true }),
    })
    const elapsed = Date.now() - started

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(elapsed).toBeLessThan(1000)
  })

  test('records paused with reason trigger_disabled when disabled', async () => {
    stored = webhook({ enabled: false })

    const res = await app.request(`/${stored._id!.toHexString()}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Webhook-Secret': SECRET },
      body: JSON.stringify({ event: 'deploy' }),
    })

    expect(res.status).toBe(200)
    expect(lastWritten()).toMatchObject({ status: 'paused', reason: 'trigger_disabled' })
  })

  test('records filtered with field_missing and value_mismatch along with filterPath', async () => {
    stored = webhook({
      payloadFilters: [
        { path: 'event.type', in: ['push'] },
        { path: 'action', in: ['opened'] },
      ],
    })

    const missing = await app.request(`/${stored._id!.toHexString()}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Webhook-Secret': SECRET },
      body: JSON.stringify({ action: 'opened' }),
    })

    expect(missing.status).toBe(200)
    expect(lastWritten()).toMatchObject({
      status: 'filtered',
      reason: 'field_missing',
      filterPath: 'event.type',
    })

    const mismatch = await app.request(`/${stored._id!.toHexString()}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Webhook-Secret': SECRET },
      body: JSON.stringify({ event: { type: 'push' }, action: 'closed' }),
    })

    expect(mismatch.status).toBe(200)
    expect(lastWritten()).toMatchObject({
      status: 'filtered',
      reason: 'value_mismatch',
      filterPath: 'action',
    })
  })

  test('records invalid_json on malformed application/json with filters without storing body', async () => {
    const filteredTrigger = webhook({ payloadFilters: [{ path: 'action', in: ['opened'] }] })

    stored = filteredTrigger
    const malformed = '{"secret":"do-not-store"'

    const filteredRes = await app.request(`/${filteredTrigger._id!.toHexString()}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Webhook-Secret': SECRET },
      body: malformed,
    })

    expect(filteredRes.status).toBe(200)
    expect(lastWritten()).toMatchObject({ status: 'failed', reason: 'invalid_json' })
    expect(JSON.stringify(lastWritten())).not.toContain('do-not-store')
  })

  test('records fired with invalid_json on malformed application/json without filters', async () => {
    const unfilteredTrigger = webhook()

    stored = unfilteredTrigger
    const malformed = '{"secret":"do-not-store"'

    const firedRes = await app.request(`/${unfilteredTrigger._id!.toHexString()}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Webhook-Secret': SECRET },
      body: malformed,
    })

    expect(firedRes.status).toBe(200)
    expect(lastWritten()).toMatchObject({ status: 'fired', reason: 'invalid_json' })
    expect(JSON.stringify(lastWritten())).not.toContain('do-not-store')
  })

  test('records fired outcome', async () => {
    const trigger = webhook()

    stored = trigger
    expect(
      (
        await app.request(`/${trigger._id!.toHexString()}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'X-Webhook-Secret': SECRET },
          body: JSON.stringify({ ok: 1 }),
        })
      ).status,
    ).toBe(200)
    expect(lastWritten()).toMatchObject({ status: 'fired' })
    expect(lastWritten()?.reason).toBeUndefined()
  })

  test('records held and rate_limited outcomes', async () => {
    const trigger = webhook({ minIntervalSeconds: 300, lastRunAt: new Date(Date.now() - 60_000) })

    stored = trigger
    lastRunAt = trigger.lastRunAt
    expect(
      (
        await app.request(`/${trigger._id!.toHexString()}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'X-Webhook-Secret': SECRET },
          body: JSON.stringify({ ok: 2 }),
        })
      ).status,
    ).toBe(202)
    expect(lastWritten()).toMatchObject({ status: 'held' })

    queueUp = false
    held.length = 0
    expect(
      (
        await app.request(`/${trigger._id!.toHexString()}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'X-Webhook-Secret': SECRET },
          body: JSON.stringify({ ok: 3 }),
        })
      ).status,
    ).toBe(429)
    expect(lastWritten()).toMatchObject({ status: 'failed', reason: 'rate_limited' })
  })

  test('records paused, queue unavailable, and unexpected failure outcomes', async () => {
    const trigger = webhook()

    stored = trigger
    refusal = new AppError(409, 'trigger_target_session_archived', 'Paused')
    expect(
      (
        await app.request(`/${trigger._id!.toHexString()}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'X-Webhook-Secret': SECRET },
          body: JSON.stringify({ ok: 4 }),
        })
      ).status,
    ).toBe(200)
    expect(lastWritten()).toMatchObject({ status: 'paused', reason: 'paused' })

    refusal = new AppError(429, 'conversation_queue_unavailable', 'Busy')
    expect(
      (
        await app.request(`/${trigger._id!.toHexString()}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'X-Webhook-Secret': SECRET },
          body: JSON.stringify({ ok: 5 }),
        })
      ).status,
    ).toBe(429)
    expect(lastWritten()).toMatchObject({ status: 'failed', reason: 'unavailable' })

    refusal = new Error('boom')
    expect(
      (
        await app.request(`/${trigger._id!.toHexString()}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'X-Webhook-Secret': SECRET },
          body: JSON.stringify({ ok: 6 }),
        })
      ).status,
    ).toBe(500)
    expect(lastWritten()).toMatchObject({ status: 'failed', reason: 'unavailable' })
  })
})
