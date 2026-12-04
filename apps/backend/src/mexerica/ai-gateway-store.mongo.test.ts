import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb, db } from '@/lib/db'

import { mongoAiGatewayStore } from './ai-gateway-store'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const user = `ai-gateway-test-${crypto.randomUUID()}`

describe.skipIf(!mongoEnabled)('IA do Mexerica store with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await db()
      .collection('mexerica_ai_gateway_counters')
      .deleteMany({ _id: { $regex: `^${user}:` } } as never)
    await db().collection('mexerica_ai_gateway_usage').deleteMany({ userId: user })
    await closeDb()
  })

  test('counts no more than the limit when requests reserve at once', async () => {
    const store = mongoAiGatewayStore()
    const results = await Promise.all(
      Array.from({ length: 20 }, () => store.reserve(user, '2026-12-04', 5)),
    )

    expect(results.filter(Boolean)).toHaveLength(5)
    expect(await store.reserve(user, '2026-12-05', 5)).toBe(true)
  })

  test('records usage numbers', async () => {
    await mongoAiGatewayStore().record({
      userId: user,
      teamId: null,
      plan: 'none',
      route: 'mexerica',
      status: 200,
      promptTokens: 1,
      completionTokens: 2,
      totalTokens: 3,
      costUsd: null,
      createdAt: new Date(),
    })

    expect(
      await db().collection('mexerica_ai_gateway_usage').countDocuments({ userId: user }),
    ).toBe(1)
  })
})
