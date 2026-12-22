// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHmac } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { encryptWebhookSecret } from '@/lib/byos/secrets'
import { AppError, errorHandler } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'
import { useTriggerExecutor } from '@/lib/test/doubles/trigger-executor'
import { useTriggerScheduler } from '@/lib/test/doubles/trigger-scheduler'

import type { AgentTrigger } from '@/lib/agent/trigger-db'

const SECRET = 'a'.repeat(64)
const fires: { trigger: AgentTrigger; payload: unknown; options: Record<string, unknown> }[] = []
let stored: AgentTrigger

let lastRunAt: Date | undefined
let refusal: Error | undefined
const held: unknown[] = []
const flushes: { triggerId: string; delayMs: number }[] = []

type ClaimedDelivery = { _id: ObjectId; triggerId: string; deliveryId: string; leaseUntil?: Date }
const claimedDeliveries = new Map<string, ClaimedDelivery>()
const claimedById = ({ _id }: { _id: ObjectId }) =>
  [...claimedDeliveries].find(([, doc]) => doc._id.equals(_id))
let queueUp = true

useDb({
  db: () => ({
    collection: (name: string) => {
      if (name === 'mexerica_webhook_deliveries') {
        return {
          insertOne: (doc: Omit<ClaimedDelivery, '_id'>) => {
            const key = `${doc.triggerId}:${doc.deliveryId}`

            if (claimedDeliveries.has(key)) {
              const err = new Error('E11000 duplicate key error') as Error & { code: number }

              err.code = 11000

              return Promise.reject(err)
            }
            const _id = new ObjectId()

            claimedDeliveries.set(key, { ...doc, _id })

            return Promise.resolve({ insertedId: _id })
          },
          // No lease ends during these tests.
          findOneAndUpdate: () => Promise.resolve(null),
          findOne: (filter: { triggerId: string; deliveryId: string }) =>
            Promise.resolve(
              claimedDeliveries.get(`${filter.triggerId}:${filter.deliveryId}`) ?? null,
            ),
          updateOne: (filter: { _id: ObjectId }) => {
            delete claimedById(filter)?.[1].leaseUntil

            return Promise.resolve({ modifiedCount: 1 })
          },
          deleteOne: (filter: { _id: ObjectId }) => {
            claimedDeliveries.delete(claimedById(filter)?.[0] ?? '')

            return Promise.resolve({ deletedCount: 1 })
          },
        }
      }

      return {
        findOne: () => Promise.resolve(stored),
        updateOne: (_filter: unknown, update?: Record<string, unknown>) => {
          if (update && '$pop' in update) held.pop()

          return Promise.resolve({})
        },
        // The cooldown claim, as Mongo runs it: it wins only once its window has passed.
        findOneAndUpdate: (
          filter: { $or?: [unknown, { lastRunAt: { $lte: Date } }] },
          update: { $push?: { heldDeliveries: { $each: unknown[] } } },
        ) => {
          // The hold: pushes a delivery and returns the Trigger as it was before.
          if (update.$push) {
            const before = [...held]

            held.push(...update.$push.heldDeliveries.$each)

            return Promise.resolve({ heldDeliveries: before })
          }
          const cutoff = filter.$or![1].lastRunAt.$lte

          if (lastRunAt && lastRunAt > cutoff) return Promise.resolve(null)
          lastRunAt = new Date()

          // Taking the window takes what was held with it.
          return Promise.resolve({ ...stored, heldDeliveries: held.splice(0) })
        },
      }
    },
  }),
})
useTriggerScheduler({
  enqueueHeldFlush: (triggerId, delayMs) => {
    if (queueUp) flushes.push({ triggerId, delayMs })

    return Promise.resolve(queueUp)
  },
})
function fired(trigger: AgentTrigger, payload: unknown, options: Record<string, unknown>) {
  if (refusal) return Promise.reject(refusal)
  fires.push({ trigger, payload, options })

  return Promise.resolve({ sessionId: 'session', run: Promise.race([]) })
}
useTriggerExecutor({
  fireTrigger: fired,
  executeTrigger: (trigger, payload, options) =>
    fired(trigger, payload, options).then(({ sessionId }) => sessionId),
})
const { webhooksRoutes } = await import('./webhooks')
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
    ...overrides,
  } as AgentTrigger
}

async function post(body: unknown = { status: 'firing' }, headers: Record<string, string> = {}) {
  return await app.request(`/${stored._id!.toHexString()}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Webhook-Secret': SECRET, ...headers },
    body: JSON.stringify(body),
  })
}

// Signed SNS envelope whose certificate URL is not an SNS host, so verification
// fails before any network fetch.
const unverifiableSnsEnvelope = {
  Type: 'Notification',
  MessageId: 'message-1',
  TopicArn: 'arn:aws:sns:us-east-1:123456789012:alerts',
  Message: '{"AlarmName":"High CPU","NewStateValue":"ALARM"}',
  Timestamp: '2026-07-23T10:00:00.000Z',
  SignatureVersion: '2',
  Signature: 'forged',
  SigningCertURL: 'https://example.test/SimpleNotificationService-x.pem',
}

const KEY_ENVS = [
  'LINODE_BYOK_ENCRYPTION_KEY',
  'CLOUDFLARE_BYOK_ENCRYPTION_KEY',
  'MEXERICA_WEBHOOK_ENCRYPTION_KEY',
] as const
const savedEnv = Object.fromEntries(KEY_ENVS.map((name) => [name, process.env[name]]))

beforeAll(() => {
  for (const name of KEY_ENVS) delete process.env[name]
  process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY = 'b'.repeat(64)
})

afterAll(() => {
  for (const name of KEY_ENVS) {
    if (savedEnv[name] === undefined) delete process.env[name]
    else process.env[name] = savedEnv[name]
  }
})

beforeEach(() => {
  fires.length = 0
  lastRunAt = undefined
  refusal = undefined
  held.length = 0
  flushes.length = 0
  claimedDeliveries.clear()
  queueUp = true
})

describe('POST /webhooks/:triggerId', () => {
  test('delivers a bound Trigger through the executor with its payload', async () => {
    stored = webhook()

    const res = await post({ status: 'firing' })

    expect(res.status).toBe(200)
    expect(fires).toHaveLength(1)
    expect(fires[0]?.payload).toEqual({ status: 'firing' })
    expect(fires[0]?.options).toEqual({ runKind: 'webhook', webhookSource: 'secret' })
  })

  test('rejects the secret before looking at the body', async () => {
    stored = webhook()

    const res = await app.request(`/${stored._id!.toHexString()}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Webhook-Secret': 'b'.repeat(64) },
      body: JSON.stringify(unverifiableSnsEnvelope),
    })

    expect(res.status).toBe(401)
    expect(await res.json()).toMatchObject({ error: { code: 'invalid_secret' } })
    expect(fires).toHaveLength(0)
  })

  test('delivers a generic payload with its own Type field unchanged', async () => {
    stored = webhook()

    const res = await post({ Type: 'Notification', status: 'firing' })

    expect(res.status).toBe(200)
    expect(fires[0]?.payload).toEqual({ Type: 'Notification', status: 'firing' })
  })

  test('treats a signed SNS envelope as SNS even without the header', async () => {
    stored = webhook()

    const res = await post(unverifiableSnsEnvelope)

    expect(res.status).toBe(401)
    expect(await res.json()).toMatchObject({ error: { code: 'invalid_sns_message' } })
    expect(fires).toHaveLength(0)
  })

  test('refuses an SNS header whose body is not a signed envelope', async () => {
    stored = webhook()

    const res = await post({ status: 'firing' }, { 'x-amz-sns-message-type': 'Notification' })

    expect(res.status).toBe(401)
    expect(fires).toHaveLength(0)
  })

  test('still refuses a disabled Trigger without firing', async () => {
    stored = webhook({ enabled: false })

    const res = await post()

    expect(await res.json()).toMatchObject({ ok: false, reason: 'trigger_disabled' })
    expect(fires).toHaveLength(0)
  })

  test('two alerts a few seconds apart both reach the Task, in order', async () => {
    stored = webhook()

    const firing = await post({ status: 'firing' })
    const resolved = await post({ status: 'resolved' })

    expect([firing.status, resolved.status]).toEqual([200, 200])
    expect(await resolved.json()).toEqual({ ok: true })
    expect(fires.map((fire) => fire.payload)).toEqual([
      { status: 'firing' },
      { status: 'resolved' },
    ])
  })

  test('answers only once the conversation has the delivery, and never while running it', async () => {
    stored = webhook()

    // fired()'s turn never finishes, so a response here means it did not wait for the run.
    const res = await post()

    expect(res.status).toBe(200)
    expect(fires).toHaveLength(1)
  })

  test('asks the sender to retry when the conversation cannot take the delivery', async () => {
    stored = webhook()
    refusal = new AppError(
      429,
      'conversation_queue_unavailable',
      'Thread message could not be queued.',
    )

    const res = await post()

    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('30')
    expect(await res.json()).toMatchObject({ ok: false, reason: 'conversation_queue_unavailable' })
  })

  test('a failed delivery is an error the sender sees, not an ok', async () => {
    stored = webhook()
    refusal = new Error('mongo is down')

    expect((await post()).status).toBe(500)
  })

  test.each([
    'trigger_target_session_invalid',
    'trigger_target_session_archived',
    'trigger_execution_principal_invalid',
  ])(
    'a Trigger paused by its own checks (%s) answers like a disabled one, not a 4xx',
    async (code) => {
      stored = webhook()
      refusal = new AppError(409, code, 'The Trigger was paused')

      const res = await post()

      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ ok: false, reason: code })
    },
  )

  test('any other conflict on the way is an error, not a delivery', async () => {
    stored = webhook()
    refusal = new AppError(409, 'turn_conflict', 'Another turn holds the conversation')

    expect((await post()).status).toBe(409)
  })

  test('a delivery inside the window is held and fired when the window ends', async () => {
    stored = webhook({ minIntervalSeconds: 300, lastRunAt: new Date(Date.now() - 120_000) })
    lastRunAt = stored.lastRunAt

    const res = await post({ action: 'synchronize' })

    expect(res.status).toBe(202)
    expect(await res.json()).toEqual({ ok: true, held: true, firesInSeconds: 180 })
    expect(held).toMatchObject([
      { __held: true, payload: { action: 'synchronize' }, meta: { source: 'secret' } },
    ])
    expect(flushes).toEqual([{ triggerId: String(stored._id), delayMs: 180_000 }])
    expect(fires).toHaveLength(0)
  })

  test('one flush is pending per batch: a second hold joins it, a hold after a flush starts the next', async () => {
    stored = webhook({ minIntervalSeconds: 300, lastRunAt: new Date(Date.now() - 120_000) })
    lastRunAt = stored.lastRunAt

    await post({ n: 1 })
    await post({ n: 2 })
    expect(flushes).toHaveLength(1)
    // The flush took the batch: what arrives next is not covered by the job that took it.
    held.length = 0
    await post({ n: 3 })
    expect(flushes).toHaveLength(2)
  })

  test('the delivery that opens the window fires with everything held before it', async () => {
    stored = webhook({ minIntervalSeconds: 300 })
    held.push({ n: 1 }, { n: 2 })

    expect((await post({ n: 3 })).status).toBe(200)
    expect(fires.map((f) => f.payload)).toEqual([
      { coalesced: 3, deliveries: [{ n: 1 }, { n: 2 }, { n: 3 }] },
    ])
  })

  test('a single delivery fires as it came', async () => {
    stored = webhook({ minIntervalSeconds: 300 })

    expect((await post({ n: 1 })).status).toBe(200)
    expect(fires.map((f) => f.payload)).toEqual([{ n: 1 }])
  })

  test('asks the sender to come back when nothing can fire the held delivery', async () => {
    stored = webhook({ minIntervalSeconds: 300, lastRunAt: new Date(Date.now() - 120_000) })
    lastRunAt = stored.lastRunAt
    queueUp = false

    const res = await post()

    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('180')
    expect(held).toHaveLength(0)
  })
})

describe('payload filters', () => {
  const filters = [{ path: 'action', in: ['opened', 'synchronize'] }]

  test('a delivery that fails the rules is answered and starts no turn', async () => {
    stored = webhook({ payloadFilters: filters })

    const skipped = await post({ action: 'labeled' })

    expect(skipped.status).toBe(200)
    expect(await skipped.json()).toEqual({ ok: true, skipped: true, reason: 'filtered' })
    expect(fires).toHaveLength(0)
  })

  test('a delivery that passes them fires once', async () => {
    stored = webhook({ payloadFilters: filters })

    expect((await post({ action: 'synchronize' })).status).toBe(200)
    expect(fires).toHaveLength(1)
  })

  test('a filtered delivery does not use up the cooldown', async () => {
    stored = webhook({ payloadFilters: filters, minIntervalSeconds: 300 })

    await post({ action: 'edited' })
    expect((await post({ action: 'opened' })).status).toBe(200)
    expect(fires).toHaveLength(1)
  })

  test('filters by injected webhook source, event, and deliveryId without mutating payload', async () => {
    stored = webhook({
      payloadFilters: [
        { path: 'webhook.source', in: ['github'] },
        { path: 'event', in: ['pull_request'] },
        { path: 'deliveryId', notIn: ['ignored-id'] },
      ],
    })
    const body = JSON.stringify({ action: 'opened' })
    const sig = `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`

    const filtered = await app.request(`/${stored._id!.toHexString()}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Hub-Signature-256': sig,
        'X-GitHub-Event': 'pull_request',
        'X-GitHub-Delivery': 'ignored-id',
      },
      body,
    })

    expect(filtered.status).toBe(200)
    expect(await filtered.json()).toEqual({ ok: true, skipped: true, reason: 'filtered' })
    expect(fires).toHaveLength(0)

    const passed = await app.request(`/${stored._id!.toHexString()}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Hub-Signature-256': sig,
        'X-GitHub-Event': 'pull_request',
        'X-GitHub-Delivery': 'accepted-id',
      },
      body,
    })

    expect(passed.status).toBe(200)
    expect(fires).toHaveLength(1)
    expect(fires[0]?.payload).toEqual({ action: 'opened' })
    expect(fires[0]?.options).toEqual({
      runKind: 'webhook',
      deliveryId: 'accepted-id',
      webhookSource: 'github',
      webhookEvent: 'pull_request',
      fireId: expect.stringMatching(/^webhook:[0-9a-f]{24}$/),
    })
  })
})

describe('multi-provider auth and anti-replay', () => {
  test('delivers Stripe signed webhooks and rejects replays with 200 duplicate', async () => {
    stored = webhook({ webhookAuthMode: 'stripe', minIntervalSeconds: 300 })
    const ts = String(Math.floor(Date.now() / 1000))
    const raw = JSON.stringify({ id: 'evt_stripe_1', type: 'charge.failed' })
    const sig = createHmac('sha256', SECRET).update(`${ts}.${raw}`).digest('hex')
    const headers = {
      'content-type': 'application/json',
      'Stripe-Signature': `t=${ts},v1=${sig}`,
    }

    const first = await app.request(`/${stored._id!.toHexString()}`, {
      method: 'POST',
      headers,
      body: raw,
    })

    expect(first.status).toBe(200)
    expect(await first.json()).toEqual({ ok: true })
    expect(fires).toHaveLength(1)

    const replay = await app.request(`/${stored._id!.toHexString()}`, {
      method: 'POST',
      headers,
      body: raw,
    })

    expect(replay.status).toBe(200)
    expect(await replay.json()).toEqual({ ok: true, skipped: true, reason: 'duplicate' })
    expect(fires).toHaveLength(1)

    const upperCaseReplay = await app.request(`/${stored._id!.toHexString().toUpperCase()}`, {
      method: 'POST',
      headers,
      body: raw,
    })

    expect(upperCaseReplay.status).toBe(200)
    expect(await upperCaseReplay.json()).toEqual({ ok: true, skipped: true, reason: 'duplicate' })
    expect(fires).toHaveLength(1)
  })

  test('releases replay claim on 429 retry and 500 error so sender retry succeeds', async () => {
    stored = webhook()
    const raw = JSON.stringify({ status: 'firing' })
    const sig = `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}`
    const headers = {
      'content-type': 'application/json',
      'X-Hub-Signature-256': sig,
      'X-GitHub-Event': 'issues',
      'X-GitHub-Delivery': 'retry-deliv-1',
    }

    refusal = new AppError(429, 'conversation_queue_unavailable', 'Queue full')
    const retryRes = await app.request(`/${stored._id!.toHexString()}`, {
      method: 'POST',
      headers,
      body: raw,
    })

    expect(retryRes.status).toBe(429)

    refusal = new Error('transient db outage')
    const errRes = await app.request(`/${stored._id!.toHexString()}`, {
      method: 'POST',
      headers,
      body: raw,
    })

    expect(errRes.status).toBe(500)

    refusal = undefined
    const okRes = await app.request(`/${stored._id!.toHexString()}`, {
      method: 'POST',
      headers,
      body: raw,
    })

    expect(okRes.status).toBe(200)
    expect(await okRes.json()).toEqual({ ok: true })
    expect(fires).toHaveLength(1)
  })

  test('rejects bodies exceeding 1 MiB with 413 payload_too_large', async () => {
    stored = webhook()
    const res = await app.request(`/${stored._id!.toHexString()}`, {
      method: 'POST',
      headers: {
        'X-Webhook-Secret': SECRET,
        'Content-Length': String(1024 * 1024 + 1),
      },
      body: 'x',
    })

    expect(res.status).toBe(413)
    expect(await res.json()).toMatchObject({ error: { code: 'payload_too_large' } })
  })

  test('cannot bypass anti-replay by swapping or omitting unsigned delivery headers', async () => {
    stored = webhook()
    const raw = JSON.stringify({ action: 'opened' })
    const sig = `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}`

    const first = await app.request(`/${stored._id!.toHexString()}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Hub-Signature-256': sig,
        'X-GitHub-Event': 'pull_request',
        'X-GitHub-Delivery': 'delivery-1',
      },
      body: raw,
    })

    expect(first.status).toBe(200)
    expect(fires).toHaveLength(1)

    const swappedHeader = await app.request(`/${stored._id!.toHexString()}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Hub-Signature-256': sig,
        'X-GitHub-Event': 'pull_request',
        'X-GitHub-Delivery': 'attacker-new-id',
      },
      body: raw,
    })

    expect(swappedHeader.status).toBe(200)
    expect(await swappedHeader.json()).toEqual({ ok: true, skipped: true, reason: 'duplicate' })

    const omittedHeader = await app.request(`/${stored._id!.toHexString()}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Hub-Signature-256': sig,
        'X-GitHub-Event': 'pull_request',
      },
      body: raw,
    })

    expect(omittedHeader.status).toBe(200)
    expect(await omittedHeader.json()).toEqual({ ok: true, skipped: true, reason: 'duplicate' })
    expect(fires).toHaveLength(1)
  })

  test('authenticates provider-issued webhookSigningSecret and preserves held/coalesced deliveryIds[]', async () => {
    const providerSecret = ['whsec', 'provider', 'stripe', 'key'].join('_')

    stored = webhook({
      webhookAuthMode: 'stripe',
      webhookSigningSecret: encryptWebhookSecret(providerSecret),
      minIntervalSeconds: 300,
      lastRunAt: new Date(Date.now() - 120_000),
    })
    lastRunAt = stored.lastRunAt

    const ts1 = String(Math.floor(Date.now() / 1000))
    const raw1 = JSON.stringify({ id: 'evt_held_1', type: 'invoice.paid' })
    const sig1 = createHmac('sha256', providerSecret).update(`${ts1}.${raw1}`).digest('hex')
    const heldRes = await app.request(`/${stored._id!.toHexString()}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'Stripe-Signature': `t=${ts1},v1=${sig1}` },
      body: raw1,
    })

    expect(heldRes.status).toBe(202)
    expect(held).toMatchObject([
      {
        __held: true,
        payload: { id: 'evt_held_1', type: 'invoice.paid' },
        meta: { source: 'stripe', event: 'invoice.paid', deliveryId: 'evt_held_1' },
      },
    ])

    lastRunAt = new Date(Date.now() - 301_000)
    const ts2 = String(Math.floor(Date.now() / 1000))
    const raw2 = JSON.stringify({ id: 'evt_open_2', type: 'invoice.finalized' })
    const sig2 = createHmac('sha256', providerSecret).update(`${ts2}.${raw2}`).digest('hex')
    const openRes = await app.request(`/${stored._id!.toHexString()}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'Stripe-Signature': `t=${ts2},v1=${sig2}` },
      body: raw2,
    })

    expect(openRes.status).toBe(200)
    expect(fires).toHaveLength(1)
    expect(fires[0]?.payload).toEqual({
      coalesced: 2,
      deliveries: [
        { id: 'evt_held_1', type: 'invoice.paid' },
        { id: 'evt_open_2', type: 'invoice.finalized' },
      ],
      deliveryIds: ['evt_held_1', 'evt_open_2'],
    })
    expect(fires[0]?.options).toEqual({
      runKind: 'webhook',
      deliveryIds: ['evt_held_1', 'evt_open_2'],
      fireId: expect.stringMatching(/^webhook:[0-9a-f]{24}$/),
    })
  })

  test('fires two validly signed hmac t=,v1= deliveries with identical body and different signed timestamps', async () => {
    stored = webhook({ webhookAuthMode: 'hmac' })
    const raw = JSON.stringify({ event: 'heartbeat' })
    const nowSec = Math.floor(Date.now() / 1000)
    const ts1 = String(nowSec - 60)
    const ts2 = String(nowSec)
    const sig1 = createHmac('sha256', SECRET).update(`${ts1}.${raw}`).digest('hex')
    const sig2 = createHmac('sha256', SECRET).update(`${ts2}.${raw}`).digest('hex')

    const first = await app.request(`/${stored._id!.toHexString()}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Webhook-Signature': `t=${ts1},v1=${sig1}`,
      },
      body: raw,
    })

    expect(first.status).toBe(200)
    expect(await first.json()).toEqual({ ok: true })

    const second = await app.request(`/${stored._id!.toHexString()}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Webhook-Signature': `t=${ts2},v1=${sig2}`,
      },
      body: raw,
    })

    expect(second.status).toBe(200)
    expect(await second.json()).toEqual({ ok: true })
    expect(fires).toHaveLength(2)

    const replayFirst = await app.request(`/${stored._id!.toHexString()}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Webhook-Signature': `t=${ts1},v1=${sig1}`,
      },
      body: raw,
    })

    expect(replayFirst.status).toBe(200)
    expect(await replayFirst.json()).toEqual({ ok: true, skipped: true, reason: 'duplicate' })
    expect(fires).toHaveLength(2)
  })

  test('cannot bypass Stripe anti-replay by resending signed body with text/plain Content-Type', async () => {
    stored = webhook({ webhookAuthMode: 'stripe' })
    const ts = String(Math.floor(Date.now() / 1000))
    const raw = JSON.stringify({ id: 'evt_ct_replay_1', type: 'invoice.paid' })
    const sig = createHmac('sha256', SECRET).update(`${ts}.${raw}`).digest('hex')

    const first = await app.request(`/${stored._id!.toHexString()}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'Stripe-Signature': `t=${ts},v1=${sig}`,
      },
      body: raw,
    })

    expect(first.status).toBe(200)
    expect(await first.json()).toEqual({ ok: true })
    expect(fires).toHaveLength(1)

    const secondTextPlain = await app.request(`/${stored._id!.toHexString()}`, {
      method: 'POST',
      headers: {
        'content-type': 'text/plain',
        'Stripe-Signature': `t=${ts},v1=${sig}`,
      },
      body: raw,
    })

    expect(secondTextPlain.status).toBe(200)
    expect(await secondTextPlain.json()).toEqual({ ok: true, skipped: true, reason: 'duplicate' })
    expect(fires).toHaveLength(1)
  })
})
