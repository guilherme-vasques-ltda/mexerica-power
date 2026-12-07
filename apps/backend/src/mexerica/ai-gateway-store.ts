import { db } from '@/lib/db'

import type { AiGatewayStore, AiUsage } from './ai-gateway'

type Counter = { _id: string; count: number; expiresAt: Date }

const DAY_MS = 24 * 60 * 60 * 1000
let indexes: Promise<unknown> | undefined

/** One record per request to the included AI models, read back by the admin usage figures. */
export const aiGatewayUsage = () => db().collection<AiUsage>('mexerica_ai_gateway_usage')

/**
 * The daily count and the usage record in Mongo. A count is one atomic update that only matches
 * below the limit, so requests sent at once from any number of servers cannot pass it together.
 */
export function mongoAiGatewayStore(): AiGatewayStore {
  const counters = () => db().collection<Counter>('mexerica_ai_gateway_counters')
  const usage = aiGatewayUsage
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
    async reserve(userId, day, limit) {
      await ready()
      try {
        const counted = await counters().findOneAndUpdate(
          { _id: `${userId}:${day}`, count: { $lt: limit } },
          {
            $inc: { count: 1 },
            $setOnInsert: { expiresAt: new Date(Date.parse(day) + 2 * DAY_MS) },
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
    async record(entry) {
      await ready()
      await usage().insertOne({ ...entry })
    },
  }
}
