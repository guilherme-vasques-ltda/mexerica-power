import { createHash } from 'node:crypto'

import { db } from '@/lib/db'

import type { WebhookSource } from './types'
import type { Collection, ObjectId } from 'mongodb'

const COLLECTION = 'mexerica_webhook_deliveries'
const MAX_DELIVERY_ID_CHARS = 200

export const WEBHOOK_REPLAY_TTL_MS = 48 * 60 * 60 * 1000

export type WebhookDeliveryRecord = {
  _id?: ObjectId
  triggerId: string
  deliveryId: string
  source: WebhookSource
  createdAt: Date
  expiresAt: Date
}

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
