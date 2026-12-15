import { deliveryRunKind } from '@/lib/agent/conversation-trigger-run'
import { findTriggerExecutionStatus } from '@/lib/agent/trigger-executions'
import { fireTrigger } from '@/lib/agent/trigger-executor'
import {
  resolveExecutionAuthorization,
  TRIGGER_PAUSED,
} from '@/lib/agent/trigger-executor-authorization'
import {
  claimedDeliveryPayload,
  claimWindow,
  finishWindowClaim,
} from '@/lib/agent/trigger-held-claim'
import { holdDelivery } from '@/lib/agent/trigger-held-deliveries'
import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { ClaimedTriggerDelivery } from '@/lib/agent/trigger-held-claim'
import type { Context } from 'hono'

const QUEUE_RETRY_SECONDS = 30

export type DeliveryOutcome =
  | { kind: 'fired' }
  | { kind: 'skipped'; reason: 'active_turn' }
  | { kind: 'held'; firesInSeconds: number }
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
  fireId?: string,
): Promise<DeliveryOutcome> {
  const triggerId = String(trigger._id)
  let claimed: ClaimedTriggerDelivery | undefined

  if (fireId) {
    const known = await findTriggerExecutionStatus(triggerId, fireId)

    if (known) {
      await resolveExecutionAuthorization(trigger)
      if (known === 'admitting')
        return {
          kind: 'retry',
          reason: 'trigger_admission_pending',
          retryAfterSeconds: QUEUE_RETRY_SECONDS,
        }
      if (trigger.claimedDelivery?.fireId === fireId) await finishWindowClaim(trigger, fireId)

      return known === 'skipped' ? { kind: 'skipped', reason: 'active_turn' } : { kind: 'fired' }
    }
  }

  if ((trigger.minIntervalSeconds ?? 0) > 0) {
    const claim =
      trigger.claimedDelivery && fireId === trigger.claimedDelivery.fireId
        ? trigger.claimedDelivery
        : await claimWindow(trigger, payload, fireId)

    if ('waitSeconds' in claim) {
      if (!(await holdDelivery(trigger, payload, claim.waitSeconds, fireId))) {
        return { kind: 'retry', reason: 'rate_limited', retryAfterSeconds: claim.waitSeconds }
      }
      logEvent('info', 'webhook.held', { trigger_id: triggerId, fires_in: claim.waitSeconds })

      return { kind: 'held', firesInSeconds: claim.waitSeconds }
    }
    claimed = claim
  }
  try {
    const result = await fireTrigger(trigger, claimed ? claimedDeliveryPayload(claimed) : payload, {
      runKind: deliveryRunKind(trigger.triggerType),
      ...(claimed || fireId ? { fireId: claimed?.fireId ?? fireId } : {}),
      ...(claimed
        ? { deliveryCount: claimed.deliveries.length, deliveryIds: claimed.deliveryIds }
        : {}),
    })

    if (claimed) await finishWindowClaim(trigger, claimed.fireId)

    // Accepted: the turn runs in the background, after the sender has its answer.
    if (result.status === 'skipped') return { kind: 'skipped', reason: result.reason }
    void result.run.catch((err: unknown) => {
      logError('webhook.trigger_execution_failed', err, { trigger_id: triggerId })
    })
  } catch (error) {
    logError('webhook.trigger_execution_failed', error, { trigger_id: triggerId })
    // The conversation's queue is unavailable: the sender retries, so nothing is lost.
    if (error instanceof AppError && error.status === 429)
      return { kind: 'retry', reason: error.code, retryAfterSeconds: QUEUE_RETRY_SECONDS }
    // The Trigger was just paused for a reason its owner is told; like a disabled one, a sender
    // retrying would not help, and a 4xx can make it turn the webhook off.
    if (error instanceof AppError && TRIGGER_PAUSED.has(error.code)) {
      if (claimed) await finishWindowClaim(trigger, claimed.fireId)

      return { kind: 'paused', reason: error.code }
    }
    throw error
  }

  return { kind: 'fired' }
}

/** The answer a sender gets for one delivery. */
export function deliveryResponse(c: Context, outcome: DeliveryOutcome) {
  switch (outcome.kind) {
    case 'fired':
      return c.json({ ok: true })
    case 'skipped':
      return c.json({ ok: true, skipped: true, reason: outcome.reason })
    case 'held':
      return c.json({ ok: true, held: true, firesInSeconds: outcome.firesInSeconds }, 202)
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
