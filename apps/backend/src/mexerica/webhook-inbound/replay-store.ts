import { createHash } from 'node:crypto'

import { db } from '@/lib/db'

import type { WebhookSource } from './types'
import type { Collection, ObjectId, WithId } from 'mongodb'

const COLLECTION = 'mexerica_webhook_deliveries'
const MAX_DELIVERY_ID_CHARS = 200

export const WEBHOOK_REPLAY_TTL_MS = 48 * 60 * 60 * 1000

/** A delivery not accepted by then was cut off by a server that stopped, and may be taken again. */
export const WEBHOOK_LEASE_MS = 60_000

export type WebhookDeliveryRecord = {
  _id?: ObjectId
  triggerId: string
  deliveryId: string
  source: WebhookSource
  createdAt: Date
  expiresAt: Date
  /** Set while it is being delivered; absent once accepted. */
  leaseUntil?: Date
}

export type OpenWebhookDelivery = { _id: ObjectId; leaseUntil: Date }

export type OpenedWebhookDelivery =
  | { state: 'claimed' | 'retaken'; delivery: OpenWebhookDelivery }
  | { state: 'duplicate' }
  | { state: 'busy'; retryAfterSeconds: number }

export const webhookDeliveries = (): Collection<WebhookDeliveryRecord> =>
  db().collection<WebhookDeliveryRecord>(COLLECTION)

export function normalizeDeliveryId(raw: string): string | undefined {
  const trimmed = raw.trim()

  if (!trimmed) return undefined
  if (trimmed.length <= MAX_DELIVERY_ID_CHARS) return trimmed

  return `sha256:${createHash('sha256').update(trimmed, 'utf8').digest('hex')}`
}

export async function setupWebhookReplayIndexes(): Promise<void> {
  const c = webhookDeliveries()

  await c.createIndex(
    { triggerId: 1, deliveryId: 1 },
    { unique: true, background: true, name: 'webhook_delivery_trigger_id_unique' },
  )
  await c.createIndex(
    { expiresAt: 1 },
    { expireAfterSeconds: 0, background: true, name: 'webhook_delivery_expires_at_ttl' },
  )
}

export async function claimWebhookDelivery(args: {
  triggerId: string
  deliveryId: string
  source: WebhookSource
}): Promise<'claimed' | 'duplicate'> {
  const normalized = normalizeDeliveryId(args.deliveryId)

  if (!normalized) return 'claimed'

  const now = new Date()
  const expiresAt = new Date(now.getTime() + WEBHOOK_REPLAY_TTL_MS)

  try {
    await webhookDeliveries().insertOne({
      triggerId: args.triggerId,
      deliveryId: normalized,
      source: args.source,
      createdAt: now,
      expiresAt,
    })

    return 'claimed'
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      (error as { code?: unknown }).code === 11000
    ) {
      return 'duplicate'
    }
    throw error
  }
}

export async function releaseWebhookDelivery(triggerId: string, deliveryId: string): Promise<void> {
  const normalized = normalizeDeliveryId(deliveryId)

  if (!normalized) return

  await webhookDeliveries().deleteOne({ triggerId, deliveryId: normalized })
}

/**
 * Takes a delivery until `acceptWebhookDelivery` or `dropWebhookDelivery` closes it. One that was
 * never closed is `busy` until its lease ends, then goes to the next retry as `retaken`.
 */
export async function openWebhookDelivery(
  args: { triggerId: string; deliveryId: string; source: WebhookSource },
  now = new Date(),
): Promise<OpenedWebhookDelivery> {
  const { triggerId, source } = args
  const key = { triggerId, deliveryId: normalizeDeliveryId(args.deliveryId) ?? '' }
  const leaseUntil = new Date(now.getTime() + WEBHOOK_LEASE_MS)

  try {
    const { insertedId } = await webhookDeliveries().insertOne({
      ...key,
      source,
      createdAt: now,
      expiresAt: new Date(now.getTime() + WEBHOOK_REPLAY_TTL_MS),
      leaseUntil,
    })

    return { state: 'claimed', delivery: { _id: insertedId, leaseUntil } }
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code !== 11000) throw error
  }
  const retaken = await webhookDeliveries().findOneAndUpdate(
    { ...key, leaseUntil: { $lte: now } },
    { $set: { leaseUntil } },
    { returnDocument: 'after' },
  )

  if (retaken) return { state: 'retaken', delivery: { _id: retaken._id, leaseUntil } }
  const other: WithId<WebhookDeliveryRecord> | null = await webhookDeliveries().findOne(key)

  if (other && !other.leaseUntil) return { state: 'duplicate' }
  const waitMs = other?.leaseUntil ? other.leaseUntil.getTime() - now.getTime() : 0

  return { state: 'busy', retryAfterSeconds: Math.max(1, Math.ceil(waitMs / 1000)) }
}

/** It was accepted: from now on a repeat is a duplicate. */
export const acceptWebhookDelivery = ({ _id }: OpenWebhookDelivery) =>
  webhookDeliveries().updateOne({ _id }, { $unset: { leaseUntil: '' } })

/** It was refused, so the sender's retry starts over, unless a retry already took it. */
export const dropWebhookDelivery = ({ _id, leaseUntil }: OpenWebhookDelivery) =>
  webhookDeliveries().deleteOne({ _id, leaseUntil })
