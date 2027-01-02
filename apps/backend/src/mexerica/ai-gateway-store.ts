import { db } from '@/lib/db'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import type { AiGatewayStore, AiUsage } from './ai-gateway'

/** A person's day (`<userId>:<day>`) or the whole server's (`global:<day>`). */
type Counter = { _id: string; count?: number; tokens?: number; usd?: number; expiresAt: Date }

const DAY_MS = 24 * 60 * 60 * 1000
let indexes: Promise<unknown> | undefined

const expires = (day: string) => new Date(Date.parse(day) + 2 * DAY_MS)

/** One record per request to the included AI models, read back by the admin usage figures. */
export const aiGatewayUsage = () =>
  db().collection<AiUsage & { _id: string }>('mexerica_ai_gateway_usage')

/**
 * The daily counts and the usage record in Mongo. A reservation is one atomic update per counter
 * that only matches while the reserved amount still fits under the limit, so requests sent at
 * once from any number of servers cannot pass it together. The record then swaps what was
 * reserved for what was used; a request that never records keeps its reservation.
 */
export function mongoAiGatewayStore(): AiGatewayStore {
  const counters = () => db().collection<Counter>('mexerica_ai_gateway_counters')
  const usage = aiGatewayUsage
  const ready = () => {
    indexes ??= Promise.all([
      counters().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      usage().createIndex({ userId: 1, createdAt: -1 }),
      usage().createIndex({ teamId: 1, createdAt: -1 }),
      usage().createIndex({ createdAt: 1 }),
    ]).catch((error: unknown) => {
      indexes = undefined
      throw error
    })

    return indexes
  }

  /** Adds `inc` to the counter when every field stays within its limit; false when one would not. */
  const hold = async (
    id: string,
    day: string,
    inc: Record<string, number>,
    limits: Record<string, number>,
  ) => {
    try {
      await counters().updateOne(
        { _id: id },
        { $setOnInsert: { count: 0, tokens: 0, usd: 0, expiresAt: expires(day) } },
        { upsert: true },
      )
    } catch (error) {
      // Another request created the counter first.
      if (!isDuplicateKey(error)) throw error
    }
    // `field + inc <= limit` as `not field > limit - inc`, so one atomic update checks and adds,
    // and a counter written before a field existed counts that field as zero.
    const fits = Object.fromEntries(
      Object.entries(limits).map(([field, limit]) => [
        field,
        { $not: { $gt: limit - (inc[field] ?? 0) } },
      ]),
    )
    const counted = await counters().updateOne({ _id: id, ...fits }, { $inc: inc })

    return counted.matchedCount === 1
  }

  return {
    async reserve(r, limits) {
      await ready()
      const person = `${r.userId}:${r.day}`
      const own = { count: 1, tokens: r.tokens }

      if (r.tokens > limits.tokens) return 'person'
      if (r.usd > limits.usd) return 'server'
      if (!(await hold(person, r.day, own, { count: limits.requests, tokens: limits.tokens }))) {
        return 'person'
      }
      if (await hold(`global:${r.day}`, r.day, { usd: r.usd }, { usd: limits.usd })) return 'held'
      await counters().updateOne({ _id: person }, { $inc: { count: -1, tokens: -r.tokens } })

      return 'server'
    },
    async spentUsd(day) {
      await ready()

      return (await counters().findOne({ _id: `global:${day}` }))?.usd ?? 0
    },
    async record(entry, r) {
      await ready()
      // Once per request id: a second record of the same request changes nothing.
      await usage().insertOne({ _id: entry.requestId, ...entry })
      const tokens = entry.totalTokens - r.tokens
      const usd = (entry.costUsd ?? r.usd) - r.usd

      await Promise.all([
        tokens !== 0 && counters().updateOne({ _id: `${r.userId}:${r.day}` }, { $inc: { tokens } }),
        usd !== 0 && counters().updateOne({ _id: `global:${r.day}` }, { $inc: { usd } }),
      ])
    },
  }
}

/** Tokens of IA do Mexerica a person used or holds on a UTC day, for spend guards outside the gateway. */
export async function personTokensOn(userId: string, day: string): Promise<number> {
  const counter = await db()
    .collection<Counter>('mexerica_ai_gateway_counters')
    .findOne({ _id: `${userId}:${day}` }, { projection: { tokens: 1 } })

  return counter?.tokens ?? 0
}
