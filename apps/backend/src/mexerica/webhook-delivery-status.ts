// Mexerica (MEP-906): compact, secret-safe diagnostics for the latest webhook
// delivery on a Trigger. Never persists payload bodies, headers, or secrets.
import { agentTriggers } from '@/lib/agent/trigger-db'
import { logError } from '@/lib/observability'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { DeliveryOutcome } from '@/routes/webhook-delivery'
import type { Collection, ObjectId } from 'mongodb'

export const WEBHOOK_DELIVERY_STATUSES = ['fired', 'held', 'filtered', 'paused', 'failed'] as const

export type WebhookDeliveryStatus = (typeof WEBHOOK_DELIVERY_STATUSES)[number]

export const WEBHOOK_DELIVERY_REASONS = [
  'field_missing',
  'value_mismatch',
  'trigger_disabled',
  'invalid_secret',
  'invalid_json',
  'rate_limited',
  'paused',
  'unavailable',
] as const

export type WebhookDeliveryReason = (typeof WEBHOOK_DELIVERY_REASONS)[number]

export type LastWebhookDelivery = {
  status: WebhookDeliveryStatus
  reason?: WebhookDeliveryReason
  filterPath?: string
  at: Date
}

export type LastWebhookDeliveryInput = {
  status: WebhookDeliveryStatus
  reason?: WebhookDeliveryReason
  filterPath?: string
}

export type WebhookDeliveryDeps = {
  triggers: Pick<Collection<AgentTrigger>, 'updateOne'>
  now: () => Date
}

const MAX_FILTER_PATH_LENGTH = 128
const VALID_STATUSES = new Set<string>(WEBHOOK_DELIVERY_STATUSES)
const VALID_REASONS = new Set<string>(WEBHOOK_DELIVERY_REASONS)

const defaultDeps = (): WebhookDeliveryDeps => ({
  triggers: agentTriggers(),
  now: () => new Date(),
})

/**
 * Builds the strict `lastWebhookDelivery` document. Any extra properties on
 * `input` are dropped so payloads, headers, and secrets can never be written.
 */
export function buildLastWebhookDelivery(
  input: LastWebhookDeliveryInput,
  at: Date = new Date(),
): LastWebhookDelivery {
  const status: WebhookDeliveryStatus = VALID_STATUSES.has(input.status) ? input.status : 'failed'
  const reason =
    typeof input.reason === 'string' && VALID_REASONS.has(input.reason) ? input.reason : undefined
  const filterPath =
    typeof input.filterPath === 'string' && input.filterPath.length > 0
      ? input.filterPath.slice(0, MAX_FILTER_PATH_LENGTH)
      : undefined

  return {
    status,
    ...(reason ? { reason } : {}),
    ...(filterPath ? { filterPath } : {}),
    at,
  }
}

/** Maps a `deliverToTrigger` outcome into the compact diagnostic fields. */
export function deliveryOutcomeStatus(
  outcome: DeliveryOutcome,
  options?: { invalidJson?: boolean },
): LastWebhookDeliveryInput {
  switch (outcome.kind) {
    case 'fired':
      return options?.invalidJson
        ? { status: 'fired', reason: 'invalid_json' }
        : { status: 'fired' }
    case 'held':
      return options?.invalidJson ? { status: 'held', reason: 'invalid_json' } : { status: 'held' }
    case 'paused':
      return { status: 'paused', reason: 'paused' }
    case 'retry':
      return {
        status: 'failed',
        reason: outcome.reason === 'rate_limited' ? 'rate_limited' : 'unavailable',
      }
  }
}

/**
 * Records the latest webhook delivery diagnostic on the Trigger document.
 * Best-effort: storage failures are logged and never disrupt the HTTP answer.
 */
export async function recordWebhookDelivery(
  triggerId: ObjectId | undefined,
  input: LastWebhookDeliveryInput,
  deps: WebhookDeliveryDeps = defaultDeps(),
): Promise<void> {
  if (!triggerId) return
  const lastWebhookDelivery = buildLastWebhookDelivery(input, deps.now())

  try {
    await deps.triggers.updateOne({ _id: triggerId }, { $set: { lastWebhookDelivery } })
  } catch (error) {
    logError('webhook.delivery_status_write_failed', error, { trigger_id: String(triggerId) })
  }
}
