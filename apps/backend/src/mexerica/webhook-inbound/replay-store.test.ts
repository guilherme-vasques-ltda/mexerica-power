import { createHash } from 'node:crypto'

import { beforeEach, describe, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'

const inserted: Record<string, unknown>[] = []
const deleted: Record<string, unknown>[] = []
const indexCalls: { keys: Record<string, unknown>; options: Record<string, unknown> }[] = []
let duplicateMode = false
let insertError: Error | undefined

useDb({
  db: () => ({
    collection: () => ({
      insertOne: (doc: Record<string, unknown>) => {
        if (insertError) return Promise.reject(insertError)
        if (duplicateMode) {
          const err = new Error('E11000 duplicate key error') as Error & { code: number }

          err.code = 11000

          return Promise.reject(err)
        }
        inserted.push(doc)

        return Promise.resolve({ insertedId: 'id-1' })
      },
      deleteOne: (filter: Record<string, unknown>) => {
        deleted.push(filter)

        return Promise.resolve({ deletedCount: 1 })
      },
      createIndex: (keys: Record<string, unknown>, options: Record<string, unknown>) => {
        indexCalls.push({ keys, options })

        return Promise.resolve('ok')
      },
    }),
  }),
})

const {
  WEBHOOK_REPLAY_TTL_MS,
  claimWebhookDelivery,
  normalizeDeliveryId,
  releaseWebhookDelivery,
  setupWebhookReplayIndexes,
} = await import('./replay-store')

beforeEach(() => {
  inserted.length = 0
  deleted.length = 0
  indexCalls.length = 0
  duplicateMode = false
  insertError = undefined
})

describe('normalizeDeliveryId', () => {
  test('trims whitespace, drops empty, preserves <= 200 chars, hashes > 200 chars', () => {
    expect(normalizeDeliveryId('   ')).toBeUndefined()
    expect(normalizeDeliveryId('  deliv-123  ')).toBe('deliv-123')

    const atLimit = 'x'.repeat(200)

    expect(normalizeDeliveryId(atLimit)).toBe(atLimit)

    const long = 'y'.repeat(201)
    const expectedHash = `sha256:${createHash('sha256').update(long, 'utf8').digest('hex')}`

    expect(normalizeDeliveryId(long)).toBe(expectedHash)
  })
})

describe('claimWebhookDelivery and releaseWebhookDelivery', () => {
  test('claims first delivery with 48h TTL and detects E11000 duplicates', async () => {
    const before = Date.now()
    const first = await claimWebhookDelivery({
      triggerId: 'trig-1',
      deliveryId: 'del-1',
      source: 'github',
    })

    expect(first).toBe('claimed')
    expect(inserted).toHaveLength(1)
    expect(inserted[0]).toMatchObject({
      triggerId: 'trig-1',
      deliveryId: 'del-1',
      source: 'github',
    })
    const expiresAt = inserted[0]?.expiresAt as Date

    expect(expiresAt.getTime()).toBeGreaterThanOrEqual(before + WEBHOOK_REPLAY_TTL_MS - 50)

    duplicateMode = true
    const second = await claimWebhookDelivery({
      triggerId: 'trig-1',
      deliveryId: 'del-1',
      source: 'github',
    })

    expect(second).toBe('duplicate')
  })

  test('rethrows unexpected database errors', async () => {
    insertError = new Error('connection lost')

    await expect(
      claimWebhookDelivery({ triggerId: 'trig-1', deliveryId: 'del-1', source: 'stripe' }),
    ).rejects.toThrow('connection lost')
  })

  test('releaseWebhookDelivery deletes using normalized deliveryId', async () => {
    const longId = 'z'.repeat(220)

    await releaseWebhookDelivery('trig-1', `  ${longId}  `)

    expect(deleted).toEqual([
      {
        triggerId: 'trig-1',
        deliveryId: `sha256:${createHash('sha256').update(longId, 'utf8').digest('hex')}`,
      },
    ])
  })
})

describe('setupWebhookReplayIndexes', () => {
  test('creates unique compound index and 0-second TTL index', async () => {
    await setupWebhookReplayIndexes()

    expect(indexCalls).toEqual([
      {
        keys: { triggerId: 1, deliveryId: 1 },
        options: { unique: true, background: true, name: 'webhook_delivery_trigger_id_unique' },
      },
      {
        keys: { expiresAt: 1 },
        options: {
          expireAfterSeconds: 0,
          background: true,
          name: 'webhook_delivery_expires_at_ttl',
        },
      },
    ])
  })
})
