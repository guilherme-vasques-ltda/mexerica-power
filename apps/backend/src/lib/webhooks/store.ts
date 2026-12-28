// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomBytes } from 'node:crypto'

import { db } from '@/lib/db'
import { logError } from '@/lib/observability'
import { resolveWebhookTargets } from '@/mexerica/webhooks/subscriptions'

import type { EncryptedSecret } from '@/lib/byos/secrets'
import type { PreviousSigningSecret } from '@/mexerica/webhooks/signing'
import type { WebhookDeliveryVia, WebhookScope } from '@/mexerica/webhooks/subscriptions'
import type { Collection, ObjectId } from 'mongodb'

export const WEBHOOK_EVENTS = [
  'session.started',
  'session.turn.completed',
  'session.turn.failed',
  'session.input_required',
  'task.reported',
] as const

export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number]

export type WebhookAttempt = { at: Date; status: number | null; ok: boolean; error?: string }

/** An HTTPS endpoint a team administrator registered for lifecycle events. */
export type TeamWebhook = {
  _id: ObjectId
  teamId: string
  name: string
  url: string
  /** Absent / 'session': session-bound webhooks only. 'team': also subscribes to readable team sessions. */
  scope?: WebhookScope
  events: WebhookEvent[]
  /** Sent with every request; values are write-only. */
  headers: { name: string; value: EncryptedSecret }[]
  /** Encrypted HMAC-SHA256 signing secret; returned once on creation or rotation. */
  signingSecret?: EncryptedSecret
  /** Previous secret kept active during a rotation grace window. */
  previousSigningSecret?: PreviousSigningSecret
  signingSecretRotatedAt?: Date
  enabled: boolean
  /** Why delivery switched the endpoint off. */
  disabledReason?: string
  lastDelivery?: WebhookAttempt & { type: string }
  /** Admin whose read access governs deliveries; falls back to createdBy. */
  authorizedBy?: string
  /** Events are built from what this administrator can read. */
  createdBy: string
  createdAt: Date
  updatedAt: Date
}

/**
 * One event for one endpoint. It is queued as a bare "look at this session"
 * and turned into a payload, once, on its first attempt; retries resend it.
 */
export type WebhookDelivery = {
  _id: string
  webhookId: ObjectId
  teamId: string
  sessionId: string
  /** Whether this delivery was queued by a session link or a team-wide subscription. */
  via?: WebhookDeliveryVia
  /** Forces the event type; otherwise the session's status picks it. */
  hint?: WebhookEvent
  type?: WebhookEvent
  /** Hash of the session state the payload describes, for de-duplication. */
  stateHash?: string
  body?: string
  state: 'pending' | 'delivered' | 'skipped' | 'failed'
  attempts: number
  /** Also the claim: a worker moves it forward while it holds the delivery. */
  nextAttemptAt: Date
  /** Start of the 24h automatic retry window; reset on manual retry. */
  retryWindowStartAt?: Date
  lastStatus?: number | null
  lastError?: string
  deliveredAt?: Date
  createdAt: Date
}

export const teamWebhooks = (): Collection<TeamWebhook> =>
  db().collection<TeamWebhook>('team_webhooks')

export const webhookDeliveries = (): Collection<WebhookDelivery> =>
  db().collection<WebhookDelivery>('team_webhook_deliveries')

export async function setupWebhookIndexes(): Promise<void> {
  await teamWebhooks().createIndex({ teamId: 1, enabled: 1 }, { name: 'team_webhooks_team' })
  await webhookDeliveries().createIndex(
    { state: 1, nextAttemptAt: 1 },
    { name: 'team_webhook_deliveries_due' },
  )
  // The same state is announced to an endpoint once, however many hooks fire.
  await webhookDeliveries().createIndex(
    { webhookId: 1, sessionId: 1, type: 1, stateHash: 1 },
    {
      name: 'team_webhook_deliveries_once',
      unique: true,
      partialFilterExpression: { stateHash: { $exists: true } },
    },
  )
  await webhookDeliveries().createIndex(
    { createdAt: 1 },
    { name: 'team_webhook_deliveries_ttl', expireAfterSeconds: 7 * 24 * 60 * 60 },
  )
  await webhookDeliveries().createIndex(
    { webhookId: 1, createdAt: -1 },
    { name: 'team_webhook_deliveries_by_hook' },
  )
}

/** Lets the session settle, so one burst of changes is read as one state. */
export const SETTLE_MS = 3_000

export const newEventId = () => `evt_${randomBytes(12).toString('hex')}`

/** Queues a look at the session for every matching endpoint. Never throws. */
export function queueWebhookEvents(sessionId: string, hint?: WebhookEvent): void {
  void (async () => {
    const resolved = await resolveWebhookTargets(sessionId, hint)

    if (!resolved) return
    const now = new Date()
    const nextAttemptAt = new Date(now.getTime() + SETTLE_MS)
    const docs: WebhookDelivery[] = resolved.targets.map((target) => ({
      _id: newEventId(),
      webhookId: target.webhookId,
      teamId: resolved.teamId,
      sessionId,
      via: target.via,
      ...(hint ? { hint } : {}),
      state: 'pending',
      attempts: 0,
      nextAttemptAt,
      createdAt: now,
    }))

    const [first] = docs

    if (first && docs.length === 1) await webhookDeliveries().insertOne(first)
    else await webhookDeliveries().insertMany(docs, { ordered: false })
  })().catch((error: unknown) => {
    logError('webhooks.queue_failed', error, { session_id: sessionId })
  })
}
