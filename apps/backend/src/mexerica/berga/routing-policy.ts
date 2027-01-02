// BERGA's per-bot routing rule (MEP-422): the machines and models a Bot's delegated
// work may use, and its monthly ceilings. Only the Bot's owner writes it.
import { z } from 'zod'

import { db } from '@/lib/db'
import { logError } from '@/lib/observability'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import type { Collection, ObjectId } from 'mongodb'

export type BergaScope = { teamId: string; userId: string }

const text = (max: number) => z.string().trim().min(1).max(max)

export const bergaRoutePolicySchema = z
  .object({
    runtimeIds: z.array(text(200)).max(8).optional(),
    models: z.array(text(200)).max(12).optional(),
    model: text(200).optional(),
    effort: text(100).optional(),
    maxRunsPerMonth: z.number().int().min(1).max(10_000).optional(),
    maxCostUsdPerMonth: z.number().min(0.01).max(100_000).optional(),
    summary: text(200).optional(),
    capabilities: z.array(text(40)).max(12).optional(),
  })
  .strict()
  .refine((p) => !p.model || !p.models?.length || p.models.includes(p.model), {
    message: 'model must be one of models',
    path: ['model'],
  })

export type BergaRoutePolicy = z.infer<typeof bergaRoutePolicySchema>

export const bergaRoutePolicyWrite = z
  .object({
    revision: z.number().int().min(0),
    policy: bergaRoutePolicySchema.nullable(),
  })
  .strict()

export type StoredBergaRoutePolicy = BergaScope &
  BergaRoutePolicy & {
    _id?: ObjectId
    botId: string
    revision: number
    updatedAt: Date
    updatedBy: string
  }

/** One routed step: the reservation that counts against the ceiling, and its receipt. */
export type BergaRouteReceipt = BergaScope & {
  _id?: ObjectId
  botId: string
  key: string
  month: string
  runtimeId?: string
  runtimeLabel?: string
  provider?: string
  model?: string
  effort?: string
  /** The Task the run belongs to, and whether the account's plan paid for it when it began. */
  sessionId?: string
  accountPlan?: boolean
  reason: string
  policyRevision: number
  createdAt: Date
  updatedAt: Date
  expireAt: Date
}

const RECEIPT_TTL_MS = 400 * 24 * 3600 * 1000

export const routePolicies = (): Collection<StoredBergaRoutePolicy> =>
  db().collection<StoredBergaRoutePolicy>('mexerica_berga_route_policies')
export const routeReceipts = (): Collection<BergaRouteReceipt> =>
  db().collection<BergaRouteReceipt>('mexerica_berga_route_receipts')

export async function setupBergaRoutingIndexes(): Promise<void> {
  try {
    await routePolicies().createIndex({ teamId: 1, userId: 1, botId: 1 }, { unique: true })
    await routeReceipts().createIndex({ teamId: 1, userId: 1, botId: 1, key: 1 }, { unique: true })
    await routeReceipts().createIndex({ teamId: 1, userId: 1, botId: 1, month: 1, _id: 1 })
    await routeReceipts().createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 })
  } catch (error) {
    logError('mexerica.berga.routing_indexes_failed', error)
  }
}

/** The calendar month (UTC) a ceiling counts in, as `YYYY-MM`. */
export const monthOf = (at: Date) => at.toISOString().slice(0, 7)
export const monthStart = (at: Date) => new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth()))

export async function readPolicy(
  scope: BergaScope,
  botId: string,
): Promise<StoredBergaRoutePolicy | null> {
  return routePolicies().findOne({ teamId: scope.teamId, userId: scope.userId, botId })
}

/** Saves over `revision`; null when someone saved first. A null policy clears the rule. */
export async function savePolicy(
  scope: BergaScope,
  botId: string,
  revision: number,
  policy: BergaRoutePolicy | null,
): Promise<StoredBergaRoutePolicy | null> {
  const key = { teamId: scope.teamId, userId: scope.userId, botId }

  if (policy === null) {
    const gone = await routePolicies().deleteOne({ ...key, revision })

    return gone.deletedCount === 1 || (revision === 0 && !(await readPolicy(scope, botId)))
      ? { ...key, revision: 0, updatedAt: new Date(), updatedBy: scope.userId }
      : null
  }
  const doc = { ...key, ...policy, revision: revision + 1, updatedAt: new Date() }

  try {
    if (revision === 0) {
      await routePolicies().insertOne({ ...doc, updatedBy: scope.userId })

      return { ...doc, updatedBy: scope.userId }
    }

    return await routePolicies().findOneAndReplace(
      { ...key, revision },
      { ...doc, updatedBy: scope.userId },
      { returnDocument: 'after' },
    )
  } catch (error) {
    if (isDuplicateKey(error)) return null
    throw error
  }
}

/**
 * Reserves `key` for this month and reports whether it fits under `max`. Concurrent
 * reservations agree on one order (by _id), so exactly `max` of them fit.
 */
export async function reserveRun(
  scope: BergaScope,
  botId: string,
  key: string,
  max: number | undefined,
  now: Date,
): Promise<{ fits: boolean; used: number }> {
  const filter = { teamId: scope.teamId, userId: scope.userId, botId, key }
  const month = monthOf(now)
  const mine = await routeReceipts().findOneAndUpdate(
    filter,
    {
      $setOnInsert: {
        ...filter,
        month,
        reason: '',
        policyRevision: 0,
        createdAt: now,
        expireAt: new Date(now.getTime() + RECEIPT_TTL_MS),
      },
      $set: { updatedAt: now },
    },
    { upsert: true, returnDocument: 'after' },
  )

  if (!mine?._id) throw new Error('The routing reservation was not saved.')
  const sameMonth = { teamId: scope.teamId, userId: scope.userId, botId, month: mine.month }
  const before = await routeReceipts().countDocuments({ ...sameMonth, _id: { $lt: mine._id } })

  return { fits: max === undefined || before < max, used: before + 1 }
}

export async function recordReceipt(
  scope: BergaScope,
  botId: string,
  key: string,
  fields: Pick<
    BergaRouteReceipt,
    | 'runtimeId'
    | 'runtimeLabel'
    | 'provider'
    | 'model'
    | 'effort'
    | 'sessionId'
    | 'accountPlan'
    | 'reason'
    | 'policyRevision'
  >,
): Promise<string> {
  const unset = (
    ['runtimeId', 'runtimeLabel', 'provider', 'model', 'effort', 'accountPlan'] as const
  ).filter((field) => fields[field] === undefined)
  const set = Object.fromEntries(
    Object.entries(fields as Record<string, unknown>).filter(([, v]) => v !== undefined),
  )
  const row = await routeReceipts().findOneAndUpdate(
    { teamId: scope.teamId, userId: scope.userId, botId, key },
    {
      $set: { ...set, updatedAt: new Date() },
      ...(unset.length ? { $unset: Object.fromEntries(unset.map((f) => [f, ''])) } : {}),
    },
    { returnDocument: 'after', projection: { _id: 1 } },
  )

  return row?._id.toHexString() ?? ''
}

/** These Tasks as their runs were recorded, and whether each ran only on an account's plan. */
export async function recordedTasks(scope: BergaScope, botId: string, sessionIds: string[]) {
  const rows = await routeReceipts()
    .aggregate<{ _id: string; charged: number }>([
      {
        $match: {
          teamId: scope.teamId,
          userId: scope.userId,
          botId,
          sessionId: { $in: sessionIds },
        },
      },
      { $group: { _id: '$sessionId', charged: { $sum: { $cond: ['$accountPlan', 0, 1] } } } },
    ])
    .toArray()

  return {
    recorded: rows.map((row) => row._id),
    plan: rows.filter((row) => !row.charged).map((row) => row._id),
  }
}

export async function releaseReceipt(scope: BergaScope, botId: string, key: string) {
  await routeReceipts().deleteOne({ teamId: scope.teamId, userId: scope.userId, botId, key })
}

export async function runsThisMonth(scope: BergaScope, botId: string, now: Date) {
  return routeReceipts().countDocuments({
    teamId: scope.teamId,
    userId: scope.userId,
    botId,
    month: monthOf(now),
  })
}

export async function recentReceipts(scope: BergaScope, botId: string, limit = 10) {
  return routeReceipts()
    .find(
      { teamId: scope.teamId, userId: scope.userId, botId, reason: { $ne: '' } },
      { projection: { runtimeLabel: 1, model: 1, effort: 1, reason: 1, updatedAt: 1 } },
    )
    .sort({ updatedAt: -1 })
    .limit(limit)
    .toArray()
}
