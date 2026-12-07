import { db } from '@/lib/db'

import { utcDay } from './ai-gateway-day'

import type { AiGatewayStore, AiUsage } from './ai-gateway'

/** A person's day (`<userId>:<day>`) or the whole server's (`global:<day>`). */
type Counter = { _id: string; count?: number; tokens?: number; usd?: number; expiresAt: Date }

const DAY_MS = 24 * 60 * 60 * 1000
let indexes: Promise<unknown> | undefined

const expires = (day: string) => new Date(Date.parse(day) + 2 * DAY_MS)

/**
 * The daily counts and the usage record in Mongo. A count is one atomic update that only matches
 * below the limits, so requests sent at once from any number of servers cannot pass it together.
 * Tokens and cost are known only once a request ends, so a request starts while the person, or
 * the server, is still below the cap, and the one that crosses it is the last.
 */
export function mongoAiGatewayStore(): AiGatewayStore {
  const counters = () => db().collection<Counter>('mexerica_ai_gateway_counters')
  const usage = () => db().collection<AiUsage>('mexerica_ai_gateway_usage')
  const ready = () => {
    indexes ??= Promise.all([
      counters().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      usage().createIndex({ userId: 1, createdAt: -1 }),
      usage().createIndex({ teamId: 1, createdAt: -1 }),
    ]).catch((error: unknown) => {
      indexes = undefined
      throw error
    })

    return indexes
  }

  return {
    async reserve(userId, day, limits) {
      await ready()
      try {
        const counted = await counters().findOneAndUpdate(
          {
            _id: `${userId}:${day}`,
            count: { $lt: limits.requests },
            $or: [{ tokens: { $exists: false } }, { tokens: { $lt: limits.tokens } }],
          },
          {
            $inc: { count: 1 },
            $setOnInsert: { expiresAt: expires(day) },
          },
          { upsert: true, returnDocument: 'after' },
        )

        return counted !== null
      } catch (error) {
        // The upsert of a day already at its limit collides with that day's document.
        if ((error as { code?: unknown }).code === 11000) return false
        throw error
      }
    },
    async spentUsd(day) {
      await ready()

      return (await counters().findOne({ _id: `global:${day}` }))?.usd ?? 0
    },
    async record(entry) {
      await ready()
      const day = utcDay(entry.createdAt)

      await Promise.all([
        usage().insertOne({ ...entry }),
        entry.totalTokens > 0 &&
          counters().updateOne(
            { _id: `${entry.userId}:${day}` },
            { $inc: { tokens: entry.totalTokens } },
          ),
        (entry.costUsd ?? 0) > 0 &&
          counters().updateOne(
            { _id: `global:${day}` },
            { $inc: { usd: entry.costUsd ?? 0 }, $setOnInsert: { expiresAt: expires(day) } },
            { upsert: true },
          ),
      ])
    },
  }
}
