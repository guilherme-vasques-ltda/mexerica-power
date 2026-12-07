import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb, db } from '@/lib/db'

import { mongoAiGatewayStore } from './ai-gateway-store'

import type { AiReservation } from './ai-gateway'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const user = `ai-gateway-test-${crypto.randomUUID()}`
// A day of its own per run, so the server-wide counter is this run's alone.
const day = `2000-01-01-${crypto.randomUUID()}`
const limits = { requests: 1_000, tokens: 1_000_000, usd: 1_000 }
const hold = (userId: string, tokens = 10, usd = 0.01): AiReservation => ({
  userId,
  day,
  inputTokens: tokens / 2,
  outputTokens: tokens / 2,
  tokens,
  usd,
})
const counters = () => db().collection<{ _id: string }>('mexerica_ai_gateway_counters')
const counter = async (id: string) =>
  (await counters().findOne({ _id: id })) as {
    count?: number
    tokens?: number
    usd?: number
  } | null

describe.skipIf(!mongoEnabled)('IA do Mexerica store with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await counters().deleteMany({ _id: { $regex: `^(${user}|global)` } } as never)
    await db()
      .collection('mexerica_ai_gateway_usage')
      .deleteMany({ userId: { $regex: `^${user}` } })
    await closeDb()
  })

  test('holds no more requests than the limit when they reserve at once', async () => {
    const store = mongoAiGatewayStore()
    const who = `${user}-count`
    const results = await Promise.all(
      Array.from({ length: 20 }, () => store.reserve(hold(who), { ...limits, requests: 5 })),
    )

    expect(results.filter((r) => r === 'held')).toHaveLength(5)
    expect(results.filter((r) => r === 'person')).toHaveLength(15)
  })

  test('holds no more tokens than the cap when requests reserve at once', async () => {
    const store = mongoAiGatewayStore()
    const who = `${user}-tokens`
    const results = await Promise.all(
      Array.from({ length: 20 }, () => store.reserve(hold(who, 100), { ...limits, tokens: 500 })),
    )

    expect(results.filter((r) => r === 'held')).toHaveLength(5)
    expect((await counter(`${who}:${day}`))?.tokens).toBe(500)
  })

  test('holds the server’s spending cap across accounts at once, and gives back what it refused', async () => {
    const store = mongoAiGatewayStore()
    const people = Array.from({ length: 10 }, (_, i) => `${user}-usd-${String(i)}`)
    const before = await store.spentUsd(day)
    const results = await Promise.all(
      people.map((who) => store.reserve(hold(who, 10, 0.3), { ...limits, usd: before + 1 })),
    )

    expect(results.filter((r) => r === 'held')).toHaveLength(3)
    expect(results.filter((r) => r === 'server')).toHaveLength(7)
    expect(await store.spentUsd(day)).toBeCloseTo(before + 0.9)
    for (const [i, who] of people.entries()) {
      const left = await counter(`${who}:${day}`)

      expect(left?.count ?? 0).toBe(results[i] === 'held' ? 1 : 0)
      expect(left?.tokens ?? 0).toBe(results[i] === 'held' ? 10 : 0)
    }
  })

  test('swaps what was held for what was used, once per request', async () => {
    const store = mongoAiGatewayStore()
    const who = `${user}-record`
    const r = hold(who, 1_000, 0.5)
    const before = await store.spentUsd(day)

    expect(await store.reserve(r, limits)).toBe('held')
    const usage = {
      requestId: `mexerica-${crypto.randomUUID()}`,
      userId: who,
      teamId: null,
      plan: 'none',
      route: 'mexerica',
      status: 200,
      promptTokens: 10,
      completionTokens: 5,
      totalTokens: 15,
      costUsd: 0.01,
      usageKnown: true,
      createdAt: new Date(),
    }

    await store.record(usage, r)
    expect(await store.record(usage, r).catch(() => 'refused')).toBe('refused')
    expect((await counter(`${who}:${day}`))?.tokens).toBe(15)
    expect(await store.spentUsd(day)).toBeCloseTo(before + 0.01)
    expect(await db().collection('mexerica_ai_gateway_usage').countDocuments({ userId: who })).toBe(
      1,
    )
  })

  test('holds a request that adds nothing to a counter, as with a free estimate', async () => {
    const store = mongoAiGatewayStore()

    expect(await store.reserve(hold(`${user}-free`, 10, 0), limits)).toBe('held')
  })

  test('counts a field a counter was written without as zero', async () => {
    const store = mongoAiGatewayStore()
    const who = `${user}-older`

    await counters().insertOne({ _id: `${who}:${day}`, count: 1 } as never)
    expect(await store.reserve(hold(who), limits)).toBe('held')
    expect(await counter(`${who}:${day}`)).toMatchObject({ count: 2, tokens: 10 })
  })
})
