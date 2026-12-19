// Each person's optional monthly cap on the estimated voice cost, kept in their voice preferences.
// Unset until they pick a value, so nothing is refused by default.
import { createMiddleware } from 'hono/factory'

import { AppError } from '@/lib/errors'

import { accountDeletionRequested } from '../key-store'
import { voicePreferenceCollection } from '../speech-voices'

import { capState, costSummary } from './estimate'
import { monthUsage } from './usage'

import type { CapState, CostSummary, UsageRow } from './estimate'
import type { AuthVariables } from '@/middleware/auth'
import type { Collection } from 'mongodb'

/** The most a cap may be, in USD; a typo of a few more digits is refused. */
export const COST_CAP_MAX_USD = 100_000

export type CostCapStore = {
  read(userId: string): Promise<number | null>
  /** Null removes the cap. */
  save(userId: string, usd: number | null): Promise<void>
}

/** Where the cost screen and the spending routes read from; stand-ins in tests. */
export type VoiceCostDeps = {
  caps: CostCapStore
  usage: (userId: string, at: Date, botId?: string) => Promise<UsageRow[]>
}

type CapDoc = { _id: string; costCap?: { usd: number; setAt: Date }; updatedAt?: Date }

const caps = () => voicePreferenceCollection() as unknown as Collection<CapDoc>

/** A cap saved while the account's deletion is asked for removes itself, as the other choices do. */
export function mongoCostCapStore(deletionRequested = accountDeletionRequested): CostCapStore {
  return {
    read: async (userId) =>
      (await caps().findOne({ _id: userId }, { projection: { costCap: 1 } }))?.costCap?.usd ?? null,
    save: async (userId, usd) => {
      const now = new Date()

      await caps().updateOne(
        { _id: userId },
        usd === null
          ? { $unset: { costCap: '' }, $set: { updatedAt: now } }
          : { $set: { costCap: { usd, setAt: now }, updatedAt: now } },
        { upsert: true },
      )
      if (!(await deletionRequested(userId))) return
      await caps().deleteOne({ _id: userId })
      throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
    },
  }
}

export const mongoVoiceCostDeps = (): VoiceCostDeps => ({
  caps: mongoCostCapStore(),
  usage: monthUsage,
})

/** A cap as sent: a positive amount in USD with at most two decimals, or null for none. */
export function capBody(value: unknown): number | null {
  const usd = (value as { usd?: unknown } | null)?.usd

  if (usd === null) return null
  if (
    typeof usd !== 'number' ||
    !Number.isFinite(usd) ||
    usd <= 0 ||
    usd > COST_CAP_MAX_USD ||
    Math.round(usd * 100) !== usd * 100
  )
    throw new AppError(422, 'invalid_input', 'The cap must be an amount in USD')

  return usd
}

/** The person's month, its estimate and where it stands against their cap. */
export async function personCost(
  deps: VoiceCostDeps,
  userId: string,
  now: Date,
): Promise<{ summary: CostSummary; capUsd: number | null; state: CapState }> {
  const capUsd = await deps.caps.read(userId)
  const summary = costSummary(now.toISOString().slice(0, 7), await deps.usage(userId, now))

  return { summary, capUsd, state: capState(summary.estimateUsd, capUsd) }
}

/**
 * Refuses a new spend once the month's estimate reached the person's cap. With no cap set, nothing
 * is read beyond the preference. A use already running is not cut short.
 */
export async function refuseOverCap(deps: VoiceCostDeps, userId: string, now: Date) {
  const capUsd = await deps.caps.read(userId)

  if (capUsd === null) return
  const summary = costSummary(now.toISOString().slice(0, 7), await deps.usage(userId, now))

  if (capState(summary.estimateUsd, capUsd) === 'reached')
    throw new AppError(429, 'voice_cost_cap_reached', 'The monthly voice cap you set was reached')
}

/**
 * Refuses a new spend (a POST) on the person's key once their cap is reached, while the cost screen
 * is on. A call already running goes on.
 */
export const overCapGuard = (on: () => boolean, deps: VoiceCostDeps | undefined, now: () => Date) =>
  createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
    if (c.req.method === 'POST' && on() && deps) await refuseOverCap(deps, c.get('userId'), now())
    await next()
  })
