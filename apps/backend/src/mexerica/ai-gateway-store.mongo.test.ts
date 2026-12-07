import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb, db } from '@/lib/db'

import { mongoAiGatewayStore } from './ai-gateway-store'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const user = `ai-gateway-test-${crypto.randomUUID()}`
const limits = (requests: number, tokens = 1_000_000) => ({ requests, tokens })
/** Another person, so the record test below counts only its own usage. */
const spender = `${user}-spender`
const used = (day: string, totalTokens: number, costUsd: number | null) => ({
  requestId: `mexerica-${crypto.randomUUID()}`,
  userId: spender,
  teamId: null,
  plan: 'none',
  route: 'mexerica',
  status: 200,
  promptTokens: totalTokens,
  completionTokens: 0,
  totalTokens,
  costUsd,
  createdAt: new Date(`${day}T12:00:00Z`),
})

describe.skipIf(!mongoEnabled)('IA do Mexerica store with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await db()
      .collection('mexerica_ai_gateway_counters')
      .deleteMany({ _id: { $regex: `^global:2000-` } } as never)
    await db()
      .collection('mexerica_ai_gateway_counters')
      .deleteMany({ _id: { $regex: `^${user}:` } } as never)
    await db()
      .collection('mexerica_ai_gateway_usage')
      .deleteMany({ userId: { $in: [user, spender] } })
    await closeDb()
  })

  test('counts no more than the limit when requests reserve at once', async () => {
    const store = mongoAiGatewayStore()
    const results = await Promise.all(
      Array.from({ length: 20 }, () => store.reserve(user, '2026-12-04', limits(5))),
    )

    expect(results.filter(Boolean)).toHaveLength(5)
    expect(await store.reserve(user, '2026-12-05', limits(5))).toBe(true)
  })

  test('stops a person whose tokens for the day reached the cap', async () => {
    const store = mongoAiGatewayStore()

    expect(await store.reserve(spender, '2026-12-06', limits(100, 1_000))).toBe(true)
    await store.record(used('2026-12-06', 600, null))
    expect(await store.reserve(spender, '2026-12-06', limits(100, 1_000))).toBe(true)
    await store.record(used('2026-12-06', 600, null))
    expect(await store.reserve(spender, '2026-12-06', limits(100, 1_000))).toBe(false)
    expect(await store.reserve(spender, '2026-12-07', limits(100, 1_000))).toBe(true)
  })

  test('adds every request’s estimated cost to the day’s server total', async () => {
    const store = mongoAiGatewayStore()
    const day = '2000-01-01'

    expect(await store.spentUsd(day)).toBe(0)
    await Promise.all([store.record(used(day, 10, 0.25)), store.record(used(day, 10, 0.5))])
    expect(await store.spentUsd(day)).toBeCloseTo(0.75)
  })

  test('records usage numbers', async () => {
    await mongoAiGatewayStore().record({
      requestId: 'mexerica-record-test',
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
