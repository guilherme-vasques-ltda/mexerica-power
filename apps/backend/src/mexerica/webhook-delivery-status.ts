// Mexerica (MEP-906): compact, secret-safe diagnostics for the latest webhook
// delivery on a Trigger. Never persists payload bodies, headers, or secrets.
import { agentTriggers } from '@/lib/agent/trigger-db'
import { logError } from '@/lib/observability'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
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
  'needs_review',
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
  /** Arrival timestamp captured when the authenticated webhook entered the route. */
  at?: Date
}

export type WebhookDeliveryDeps = {
  triggers: Pick<Collection<AgentTrigger>, 'updateOne'>
  now: () => Date
  /** Maximum time to wait for Mongo before returning the webhook response. */
  timeoutMs?: number
}

export const DEFAULT_RECORD_TIMEOUT_MS = 200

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
  at: Date = input.at ?? new Date(),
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

/** Same shape as `DeliveryOutcome` in routes/webhook-delivery, kept here so this module stays below the routes layer. */
type DeliveryOutcome =
  | { kind: 'fired' }
  | { kind: 'held'; firesInSeconds: number }
  | { kind: 'review' }
  | { kind: 'paused'; reason: string }
  | { kind: 'retry'; reason: string; retryAfterSeconds: number }

/** Maps a `deliverToTrigger` outcome into the compact diagnostic fields. */
export function deliveryOutcomeStatus(
  outcome: DeliveryOutcome,
  options?: { invalidJson?: boolean; at?: Date },
): LastWebhookDeliveryInput {
  const at = options?.at ? { at: options.at } : {}

  switch (outcome.kind) {
    case 'fired':
      return options?.invalidJson
        ? { status: 'fired', reason: 'invalid_json', ...at }
        : { status: 'fired', ...at }
    case 'held':
      return options?.invalidJson
        ? { status: 'held', reason: 'invalid_json', ...at }
        : { status: 'held', ...at }
    case 'review':
      return { status: 'held', reason: 'needs_review', ...at }
    case 'paused':
      return { status: 'paused', reason: 'paused', ...at }
    case 'retry':
      return {
        status: 'failed',
        reason: outcome.reason === 'rate_limited' ? 'rate_limited' : 'unavailable',
        ...at,
      }
  }
}

/**
 * Records the latest webhook delivery diagnostic on the Trigger document.
 * Monotonic by `at` (delayed writes never overwrite a newer delivery), bounded
 * by a short cancelable deadline so slow storage cannot delay HTTP responses,
 * and best-effort so failures are logged without unhandled rejections.
 */
export async function recordWebhookDelivery(
  triggerId: ObjectId | undefined,
  input: LastWebhookDeliveryInput,
  deps: WebhookDeliveryDeps = defaultDeps(),
): Promise<void> {
  if (!triggerId) return
  const at = input.at ?? deps.now()
  const lastWebhookDelivery = buildLastWebhookDelivery(input, at)
  const timeoutMs = deps.timeoutMs ?? DEFAULT_RECORD_TIMEOUT_MS
  // Use server-side maxTimeMS (never CSOT timeoutMS, which is unsafe on mongodb@7.2.0 / CVE-2026-119179).
  const options = timeoutMs > 0 ? { maxTimeMS: timeoutMs } : undefined

  const writePromise = Promise.resolve()
    .then(() =>
      deps.triggers.updateOne(
        {
          _id: triggerId,
          $or: [
            { 'lastWebhookDelivery.at': { $exists: false } },
            { 'lastWebhookDelivery.at': { $lt: at } },
          ],
        },
        { $set: { lastWebhookDelivery } },
        options,
      ),
    )
    .then(
      () => {
        /* best-effort diagnostic write */
      },
      (error: unknown) => {
        logError('webhook.delivery_status_write_failed', error, { trigger_id: String(triggerId) })
      },
    )

  if (timeoutMs <= 0) {
    await writePromise

    return
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, timeoutMs)
  })

  try {
    await Promise.race([writePromise, deadline])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/** A body sent as JSON (or as an AWS SNS message) that does not parse. */
export function isInvalidJsonBody(
  rawBody: Uint8Array,
  contentType: string,
  snsMessageType?: string,
): boolean {
  if (rawBody.byteLength === 0) return false
  if (!contentType.toLowerCase().includes('application/json') && !snsMessageType) return false
  try {
    JSON.parse(new TextDecoder().decode(rawBody))

    return false
  } catch {
    return true
  }
}
