// Native Linear tool budgets: 30 calls per turn in memory, 300 calls per hour per account in
// the database so replicas and restarts agree. Expired hourly rows disappear by TTL.
import { ObjectId } from 'mongodb'

import { rateLimited } from './connections'
import { linearToolUsage, ready } from './store'

import type { AppError } from '@/lib/errors'

export const MAX_LINEAR_CALLS_PER_TURN = 30
export const MAX_LINEAR_CALLS_PER_HOUR = 300

type Turn = { count: number; at: number }
const turns = new Map<string, Turn>()
const HOUR_MS = 60 * 60 * 1000

/** Clears in-memory per-turn counters; tests use it between turns. */
export function resetLinearLimits(): void {
  turns.clear()
}

function consumeTurn(key: string, now: number) {
  for (const [id, entry] of turns) if (now - entry.at > 2 * HOUR_MS) turns.delete(id)
  const current = turns.get(key)

  if (!current || now - current.at > 2 * HOUR_MS) {
    turns.set(key, { count: 1, at: now })

    return
  }
  if (current.count >= MAX_LINEAR_CALLS_PER_TURN) throw rateLimited(60)
  current.count += 1
  current.at = now
}

async function consumeHour(teamId: string, account: string, now: number) {
  await ready()
  const hourStart = new Date(Math.floor(now / HOUR_MS) * HOUR_MS)
  const row = await linearToolUsage().findOneAndUpdate(
    { teamId, account, hourStart },
    {
      $inc: { count: 1 },
      $setOnInsert: {
        _id: new ObjectId(),
        expiresAt: new Date(hourStart.getTime() + 2 * HOUR_MS),
      },
    },
    { upsert: true, returnDocument: 'after' },
  )

  if ((row?.count ?? 0) > MAX_LINEAR_CALLS_PER_HOUR) {
    const retryAfter = Math.max(1, Math.ceil((hourStart.getTime() + HOUR_MS - now) / 1000))

    throw rateLimited(retryAfter)
  }
}

/** Counts one tool call. `account` is null for the accounts list, which counts only per turn. */
export async function consumeLinearToolCall(
  ctx: { teamId: string; sessionId: string; turnKey?: string },
  account: string | null,
  now = Date.now(),
): Promise<void> {
  consumeTurn(ctx.turnKey ?? `session:${ctx.sessionId}`, now)
  if (account) await consumeHour(ctx.teamId, account, now)
}

export function linearLimitError(): AppError {
  return rateLimited(60)
}
