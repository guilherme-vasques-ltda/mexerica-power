import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'

import {
  claimWebhookDelivery,
  releaseWebhookDelivery,
  setupWebhookReplayIndexes,
  webhookDeliveries,
} from './replay-store'

const triggerId = new ObjectId().toHexString()

describe.skipIf(!process.env.TEST_MONGODB_URI)('webhook replay store (MongoDB)', () => {
  beforeAll(async () => {
    await connectDb()
    await setupWebhookReplayIndexes()
  })

  afterAll(async () => {
    await webhookDeliveries().deleteMany({ triggerId })
    await closeDb()
  })

  test('enforces unique + TTL indexes and atomic concurrent claim', async () => {
    const indexes = await webhookDeliveries().indexes()

    expect(
      indexes.some(
        (idx) =>
          idx.name === 'webhook_delivery_trigger_id_unique' &&
          idx.unique === true &&
          idx.key.triggerId === 1 &&
          idx.key.deliveryId === 1,
      ),
    ).toBe(true)
    expect(
      indexes.some(
        (idx) =>
          idx.name === 'webhook_delivery_expires_at_ttl' &&
          idx.expireAfterSeconds === 0 &&
          idx.key.expiresAt === 1,
      ),
    ).toBe(true)

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        claimWebhookDelivery({ triggerId, deliveryId: 'race-delivery-1', source: 'github' }),
      ),
    )

    expect(results.filter((r) => r === 'claimed')).toHaveLength(1)
    expect(results.filter((r) => r === 'duplicate')).toHaveLength(4)

    await releaseWebhookDelivery(triggerId, 'race-delivery-1')
    expect(
      await claimWebhookDelivery({ triggerId, deliveryId: 'race-delivery-1', source: 'github' }),
    ).toBe('claimed')
  })
})
