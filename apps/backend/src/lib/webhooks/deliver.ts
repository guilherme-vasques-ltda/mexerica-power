import { randomInt } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { config } from '@/config'
import { decryptWebhookSecret } from '@/lib/byos/secrets'
import { OutboundBlockedError, pinnedFetch } from '@/lib/net/safe-outbound'
import { logError } from '@/lib/observability'
import { authorizeWebhookDelivery } from '@/mexerica/webhooks/authorization'
import { buildWebhookDeliveryPayload } from '@/mexerica/webhooks/payload'
import { applyMexericaDeliveryHeaders, parseRetryAfterMs } from '@/mexerica/webhooks/signing'
import { sessionNotification } from '@/routes/mcp/notifications'

import { teamWebhooks, webhookDeliveries } from './store'

import type { TeamWebhook, WebhookAttempt, WebhookDelivery, WebhookEvent } from './store'

const TICK_MS = 2_000
const BATCH = 10
/** How long a worker holds a claimed delivery before another may take it. */
const CLAIM_MS = 60_000
const TIMEOUT_MS = 10_000

/** How long one event is retried before it is given up. */
export const RETRY_WINDOW_MS = 24 * 60 * 60 * 1000
const MAX_RETRY_MS = 60 * 60 * 1000

export type SendResult = WebhookAttempt & { retry: boolean; retryAfterMs?: number | null }

/** POSTs one event; only a 2xx counts as delivered. */
export async function sendWebhook(
  hook: Pick<TeamWebhook, 'url' | 'headers' | 'signingSecret' | 'previousSigningSecret'>,
  id: string,
  body: string,
  eventType?: string,
): Promise<SendResult> {
  const at = new Date()

  if (!config.byos.outbound.allowPrivateHosts && !hook.url.startsWith('https://')) {
    return { at, status: null, ok: false, error: 'URL must be https://', retry: false }
  }
  const headers = new Headers()

  try {
    for (const header of hook.headers) headers.set(header.name, decryptWebhookSecret(header.value))
    headers.set('content-type', 'application/json')
    headers.set('user-agent', 'Mexerica-Webhooks/1.0')
    headers.set('webhook-id', id)
    headers.set('webhook-timestamp', String(Math.floor(at.getTime() / 1000)))
    applyMexericaDeliveryHeaders({
      headers,
      id,
      body,
      at,
      eventType,
      signingSecret: hook.signingSecret,
      previousSigningSecret: hook.previousSigningSecret,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)

    return { at, status: null, ok: false, error: message.slice(0, 200), retry: false }
  }
  try {
    const res = await pinnedFetch(hook.url, {
      method: 'POST',
      headers,
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })

    await res.body?.cancel()
    if (res.ok) return { at, status: res.status, ok: true, retry: false }
    const retry = res.status >= 500 || res.status === 408 || res.status === 429
    const retryAfterMs = retry
      ? parseRetryAfterMs(res.headers.get('retry-after'), MAX_RETRY_MS)
      : null

    return {
      at,
      status: res.status,
      ok: false,
      error: `HTTP ${String(res.status)}`,
      retry,
      retryAfterMs,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const refused = error instanceof OutboundBlockedError && error.status === 400

    return { at, status: null, ok: false, error: message.slice(0, 200), retry: !refused }
  }
}

const isDuplicateKey = (error: unknown) => error instanceof MongoServerError && error.code === 11000

function retryDelay(attempts: number): number {
  const base = Math.min(config.webhooks.firstRetryMs * 2 ** (attempts - 1), MAX_RETRY_MS)

  return Math.round((base * (80 + randomInt(41))) / 100)
}

async function settle(
  delivery: WebhookDelivery,
  state: WebhookDelivery['state'],
  lastError?: string,
  extra?: { lastStatus?: number | null; deliveredAt?: Date },
) {
  const clearBody = state === 'delivered' || state === 'skipped'

  await webhookDeliveries().updateOne(
    { _id: delivery._id },
    {
      $set: {
        state,
        ...(lastError ? { lastError } : {}),
        ...(extra?.lastStatus !== undefined ? { lastStatus: extra.lastStatus } : {}),
        ...(extra?.deliveredAt ? { deliveredAt: extra.deliveredAt } : {}),
      },
      ...(clearBody ? { $unset: { body: '' as const } } : {}),
    },
  )
}

/** The payload frozen on the first attempt; null when the delivery is skipped instead. */
async function payloadOf(
  hook: TeamWebhook,
  delivery: WebhookDelivery,
  principal: string,
): Promise<{ type: WebhookEvent; body: string } | null> {
  if (delivery.type && delivery.body) return { type: delivery.type, body: delivery.body }
  const prepared = await buildWebhookDeliveryPayload(hook, delivery, principal, sessionNotification)

  if (typeof prepared === 'string') {
    await settle(delivery, 'skipped', prepared)

    return null
  }
  try {
    await webhookDeliveries().updateOne({ _id: delivery._id }, { $set: prepared })
  } catch (error) {
    if (!isDuplicateKey(error)) throw error
    await settle(delivery, 'skipped', 'This state was already announced.')

    return null
  }

  return prepared
}

async function recordFailure(
  hook: TeamWebhook,
  delivery: WebhookDelivery,
  result: SendResult,
  now: Date,
): Promise<void> {
  const attempts = delivery.attempts + 1
  const lastError = result.error ?? 'Delivery failed.'
  const windowStart = delivery.retryWindowStartAt ?? delivery.createdAt
  const expired = now.getTime() - windowStart.getTime() >= RETRY_WINDOW_MS

  if (result.retry && !expired) {
    const delay = Math.min(Math.max(retryDelay(attempts), result.retryAfterMs ?? 0), MAX_RETRY_MS)

    await webhookDeliveries().updateOne(
      { _id: delivery._id },
      {
        $set: {
          attempts,
          lastStatus: result.status,
          lastError,
          nextAttemptAt: new Date(now.getTime() + delay),
        },
      },
    )

    return
  }
  await webhookDeliveries().updateOne(
    { _id: delivery._id },
    { $set: { state: 'failed', attempts, lastStatus: result.status, lastError } },
  )
  // 410 Gone asks us to stop sending; any other failure only gives up this event.
  if (result.status === 410)
    await teamWebhooks().updateOne(
      { _id: hook._id },
      { $set: { enabled: false, disabledReason: 'The endpoint answered 410 Gone.' } },
    )
}

async function attempt(delivery: WebhookDelivery, now: Date): Promise<void> {
  const hook = await teamWebhooks().findOne({ _id: delivery.webhookId })

  if (!hook) {
    await settle(delivery, 'skipped', 'The endpoint was deleted.')

    return
  }
  const auth = await authorizeWebhookDelivery(hook, delivery)

  if (!auth.ok) {
    await settle(delivery, 'skipped', auth.reason)

    return
  }
  const payload = await payloadOf(hook, delivery, auth.principal)

  if (!payload) return
  const result = await sendWebhook(hook, delivery._id, payload.body, payload.type)
  const { retry: _retry, retryAfterMs: _retryAfterMs, ...lastDelivery } = result

  await teamWebhooks().updateOne(
    { _id: hook._id },
    { $set: { lastDelivery: { ...lastDelivery, type: payload.type } } },
  )
  if (result.ok) {
    await settle(delivery, 'delivered', undefined, {
      lastStatus: result.status,
      deliveredAt: result.at,
    })
  } else {
    await recordFailure(hook, delivery, result, now)
  }
}

/** Claims and attempts up to one batch of due deliveries; returns how many it took. */
export async function deliverDueWebhooks(now = new Date()): Promise<number> {
  const claimed: WebhookDelivery[] = []

  while (claimed.length < BATCH) {
    const delivery = await webhookDeliveries().findOneAndUpdate(
      { state: 'pending', nextAttemptAt: { $lte: now } },
      { $set: { nextAttemptAt: new Date(now.getTime() + CLAIM_MS) } },
      { sort: { nextAttemptAt: 1 } },
    )

    if (!delivery) break
    claimed.push(delivery)
  }
  await Promise.all(
    claimed.map((delivery) =>
      attempt(delivery, now).catch(async (error: unknown) => {
        logError('webhooks.delivery_failed', error, { delivery_id: delivery._id })
        await settle(delivery, 'failed', 'Internal error.').catch(() => null)
      }),
    ),
  )

  return claimed.length
}

export function startWebhookDelivery(): () => void {
  let running = false
  const tick = async () => {
    if (running) return
    running = true
    try {
      let taken = BATCH

      while (taken === BATCH) taken = await deliverDueWebhooks()
    } catch (error) {
      logError('webhooks.tick_failed', error)
    } finally {
      running = false
    }
  }
  const timer = setInterval(() => void tick(), TICK_MS)

  timer.unref()

  return () => {
    clearInterval(timer)
  }
}
