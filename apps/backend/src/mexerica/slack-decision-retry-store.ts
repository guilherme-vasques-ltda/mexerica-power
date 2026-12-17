import { db } from '@/lib/db'

import { slackCardKey } from './slack-decision-sync'

import type { DecisionClosureMeta } from '@/lib/agent/db/closed-input-requests'
import type { SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'

export type SlackDecisionReconcileJob = {
  _id: string
  requestId: string
  sessionId?: string
  teamId?: string
  question?: string
  sensitive?: boolean
  ref: SlackDecisionMessageRef
  fallbackResolution?: DecisionClosureMeta
  attempts: number
  nextAttemptAt: Date
  expiresAt: Date
  updatedAt: Date
}

export type RetryCollection = {
  updateOne: (
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
    options?: Record<string, unknown>,
  ) => Promise<unknown>
  deleteOne: (filter: Record<string, unknown>) => Promise<unknown>
  find: (
    filter: Record<string, unknown>,
    options?: Record<string, unknown>,
  ) => { toArray: () => Promise<SlackDecisionReconcileJob[]> }
  createIndex?: (
    keys: Record<string, 1 | -1>,
    options?: { expireAfterSeconds?: number },
  ) => Promise<unknown>
}

export const RETRY_BASE_DELAY_MS = 1_000
export const RETRY_MAX_DELAY_MS = 60_000
export const MAX_RETRY_ATTEMPTS = 12
const RETRY_TTL_MS = 24 * 60 * 60_000

const reconcileJobs = () =>
  db().collection<SlackDecisionReconcileJob>('mexerica_slack_decision_reconcile_jobs')

const indexedDbs = new WeakMap<object, Promise<unknown>>()

export function resolveRetryCollection(): { col: RetryCollection; canIndex: boolean } | null {
  try {
    const col = reconcileJobs() as unknown as RetryCollection & Record<string, unknown>
    const isRealMongo = Object.prototype.hasOwnProperty.call(col, 's')
    const isTestDouble =
      Object.prototype.hasOwnProperty.call(col, 'updateOne') &&
      Object.prototype.hasOwnProperty.call(col, 'deleteOne') &&
      Object.prototype.hasOwnProperty.call(col, 'find')

    if (!isRealMongo && !isTestDouble) return null

    return {
      col,
      canIndex: isRealMongo || Object.prototype.hasOwnProperty.call(col, 'createIndex'),
    }
  } catch {
    return null
  }
}

export function ensureRetryIndexes(col: RetryCollection, canIndex: boolean): Promise<unknown> {
  if (!canIndex || !col.createIndex) return Promise.resolve()
  const dbRef = (col as { db?: unknown }).db
  const cacheKey = dbRef && typeof dbRef === 'object' ? dbRef : col
  let pending = indexedDbs.get(cacheKey)

  if (!pending) {
    pending = Promise.all([
      col.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      col.createIndex({ nextAttemptAt: 1 }),
    ]).catch((error: unknown) => {
      indexedDbs.delete(cacheKey)
      throw error
    })
    indexedDbs.set(cacheKey, pending)
  }

  return pending
}

export function reconcileJobId(ref: SlackDecisionMessageRef, requestId: string): string {
  return `${slackCardKey(ref)}:${requestId}`
}

/**
 * Durably enqueues an idempotent Slack decision card reconciliation retry in MongoDB
 * (`mexerica_slack_decision_reconcile_jobs`). Safe across process restarts and multiple replicas.
 */
export async function enqueueSlackDecisionReconcileRetry(args: {
  requestId: string
  sessionId?: string
  teamId?: string
  question?: string
  sensitive?: boolean
  ref: SlackDecisionMessageRef
  fallbackResolution?: DecisionClosureMeta
  delayMs?: number
}): Promise<boolean> {
  const resolved = resolveRetryCollection()

  if (!resolved) return false
  const { col, canIndex } = resolved

  await ensureRetryIndexes(col, canIndex)
  const now = Date.now()

  await col.updateOne(
    { _id: reconcileJobId(args.ref, args.requestId) },
    {
      $setOnInsert: { attempts: 0 },
      $set: {
        requestId: args.requestId,
        ...(args.sessionId ? { sessionId: args.sessionId } : {}),
        ...(args.teamId ? { teamId: args.teamId } : {}),
        ...(args.question !== undefined ? { question: args.question } : {}),
        ...(args.sensitive !== undefined ? { sensitive: args.sensitive } : {}),
        ref: args.ref,
        ...(args.fallbackResolution ? { fallbackResolution: args.fallbackResolution } : {}),
        nextAttemptAt: new Date(now + (args.delayMs ?? RETRY_BASE_DELAY_MS)),
        expiresAt: new Date(now + RETRY_TTL_MS),
        updatedAt: new Date(now),
      },
    },
    { upsert: true },
  )

  return true
}
