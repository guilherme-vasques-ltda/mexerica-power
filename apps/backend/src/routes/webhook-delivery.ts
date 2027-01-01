// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { TRIGGER_PAUSED } from '@/lib/agent/trigger-executor-authorization'
import { claimWindow } from '@/lib/agent/trigger-held-claim'
import { holdDelivery } from '@/lib/agent/trigger-held-deliveries'
import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'
import { ACCOUNT_DISABLED, isAccountDisabled } from '@/mexerica/account-standing'
import { holdSuspicious } from '@/mexerica/held-messages/hold'
import { fireKept, keepDelivery, keepUnder } from '@/mexerica/kept-deliveries/keep'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { FiringPayload } from '@/lib/agent/trigger-held-claim'
import type { WebhookDeliveryMeta } from '@/mexerica/webhook-inbound'
import type { Context } from 'hono'

const QUEUE_RETRY_SECONDS = 30

export type DeliveryOutcome =
  | { kind: 'fired' }
  | { kind: 'held'; firesInSeconds: number }
  | { kind: 'review' }
  | { kind: 'paused'; reason: string }
  | { kind: 'retry'; reason: string; retryAfterSeconds: number }

/**
 * A delivery is accepted or refused, never acknowledged and dropped. Deliveries close together
 * need no guard: a busy conversation parks them and runs them together in its next turn. A
 * Trigger set to fire at most every minIntervalSeconds holds what arrives inside the window
 * and fires it all once the window ends, because senders such as GitHub never retry a 429.
 */
export async function deliverToTrigger(
  trigger: AgentTrigger,
  payload: unknown,
  meta?: WebhookDeliveryMeta,
  /** The same for every try of an event whose sender has no meta to carry it. */
  fireId: string = meta?.fireId ?? randomUUID(),
): Promise<DeliveryOutcome> {
  const triggerId = String(trigger._id)
  // Mexerica (MEP-1558): one that reads like a planted order waits for its owner, outside the window.
  const review = await holdSuspicious(trigger, payload, meta)

  if (review) return review
  let firing: FiringPayload = { payload, coalesced: false, ...(meta ? { meta } : {}) }

  if ((trigger.minIntervalSeconds ?? 0) > 0) {
    const claim = await claimWindow(trigger, payload, meta, keepUnder(fireId))

    if ('waitSeconds' in claim) {
      if (!(await holdDelivery(trigger, payload, claim.waitSeconds, meta))) {
        return { kind: 'retry', reason: 'rate_limited', retryAfterSeconds: claim.waitSeconds }
      }
      logEvent('info', 'webhook.held', { trigger_id: triggerId, fires_in: claim.waitSeconds })

      return { kind: 'held', firesInSeconds: claim.waitSeconds }
    }
    firing = claim
  } else await keepDelivery(trigger, payload, meta, fireId)
  try {
    const { run } = await fireKept(trigger, firing, fireId)

    // Accepted: the turn runs in the background, after the sender has its answer.
    void run.catch((err: unknown) => {
      logError('webhook.trigger_execution_failed', err, { trigger_id: triggerId })
    })
  } catch (error) {
    // The account it runs as is blocked: the Trigger stays on, and the sender is not told to retry.
    if (isAccountDisabled(error)) return { kind: 'paused', reason: ACCOUNT_DISABLED }
    logError('webhook.trigger_execution_failed', error, { trigger_id: triggerId })
    // The conversation's queue is unavailable: the sender retries, so nothing is lost.
    if (error instanceof AppError && error.status === 429)
      return { kind: 'retry', reason: error.code, retryAfterSeconds: QUEUE_RETRY_SECONDS }
    // The Trigger was just paused for a reason its owner is told; like a disabled one, a sender
    // retrying would not help, and a 4xx can make it turn the webhook off.
    if (error instanceof AppError && TRIGGER_PAUSED.has(error.code))
      return { kind: 'paused', reason: error.code }
    throw error
  }

  return { kind: 'fired' }
}

/** The answer a sender gets for one delivery. */
export function deliveryResponse(c: Context, outcome: DeliveryOutcome) {
  switch (outcome.kind) {
    case 'fired':
      return c.json({ ok: true })
    case 'held':
      return c.json({ ok: true, held: true, firesInSeconds: outcome.firesInSeconds }, 202)
    case 'review':
      return c.json({ ok: true, held: true, reason: 'needs_review' }, 202)
    case 'paused':
      return c.json({ ok: false, reason: outcome.reason }, 200)
    case 'retry':
      return refuse(c, outcome.retryAfterSeconds, outcome.reason)
  }
}

export function refuse(c: Context, retryAfterSeconds: number, reason: string) {
  c.header('Retry-After', String(retryAfterSeconds))

  return c.json({ ok: false, reason, retryAfterSeconds }, 429)
}
