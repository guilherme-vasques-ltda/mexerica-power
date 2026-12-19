import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { isTransientMongoError, toReconcileDbError } from './slack-decision-errors'
import {
  isSlackCardLockError,
  isTransientSlackUpdateError,
  slackCardKey,
} from './slack-decision-sync'

import type { SlackCardLeaseGuard } from './slack-decision-sync'
import type { DecisionClosureMeta } from '@/lib/agent/db/closed-input-requests'
import type { SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'
import type { ClientSession } from 'mongodb'

export type SlackDecisionReconcileJobKind =
  'standard' | 'orphan_open' | 'orphan_closed' | 'publish_intent'

export type SlackDecisionReconcileJob = {
  _id: string
  requestId: string
  sessionId: string
  ownerUserId: string
  teamId?: string
  question?: string
  sensitive?: boolean
  kind?: SlackDecisionReconcileJobKind
  ref: SlackDecisionMessageRef
  fallbackResolution?: DecisionClosureMeta
  correlationId?: string
  publishStartedAt?: Date
  publishRevision?: number
  publishLookupCursor?: string
  cursorResetCount?: number
  enqueueToken?: string
  attempts: number
  nextAttemptAt: Date
  expiresAt: Date
  updatedAt: Date
}

type Doc = Record<string, unknown>

export type RetryCollection = {
  findOne?: (filter: Doc) => Promise<SlackDecisionReconcileJob | null>
  updateOne: (filter: Doc, update: Doc, options?: Doc) => Promise<unknown>
  deleteOne: (filter: Doc) => Promise<unknown>
  deleteMany?: (filter: Doc, options?: Doc) => Promise<unknown>
  find: (filter: Doc, options?: Doc) => { toArray: () => Promise<SlackDecisionReconcileJob[]> }
  createIndex?: (k: Record<string, 1 | -1>, o?: { expireAfterSeconds?: number }) => Promise<unknown>
}

export const RETRY_BASE_DELAY_MS = 1_000
export const RETRY_MAX_DELAY_MS = 60_000
export const MAX_RETRY_ATTEMPTS = 12
const RETRY_TTL_MS = 24 * 60 * 60_000

const reconcileJobs = () =>
  db().collection<SlackDecisionReconcileJob>('mexerica_slack_decision_reconcile_jobs')

const indexedDbs = new WeakMap<object, Promise<unknown>>()

const hasOwn = (obj: object, prop: string) => Object.prototype.hasOwnProperty.call(obj, prop)

export function resolveRetryCollection(): { col: RetryCollection; canIndex: boolean } | null {
  try {
    const col = reconcileJobs() as unknown as RetryCollection & Record<string, unknown>
    const isRealMongo = hasOwn(col, 's')
    const isTestDouble = hasOwn(col, 'updateOne') && hasOwn(col, 'deleteOne') && hasOwn(col, 'find')

    return isRealMongo || isTestDouble
      ? { col, canIndex: isRealMongo || hasOwn(col, 'createIndex') }
      : null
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
    const keys: Record<string, 1>[] = [
      { nextAttemptAt: 1 },
      { teamId: 1 },
      { ownerUserId: 1 },
      { sessionId: 1 },
    ]

    pending = Promise.all([
      col.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      ...keys.map((spec) => col.createIndex?.(spec)),
    ]).catch((error: unknown) => {
      indexedDbs.delete(cacheKey)
      throw error
    })
    indexedDbs.set(cacheKey, pending)
  }

  return pending
}

export const reconcileJobId = (ref: SlackDecisionMessageRef, requestId: string): string =>
  `${slackCardKey(ref)}:${requestId}`

export const jobCasFilter = (job: SlackDecisionReconcileJob): Doc =>
  job.enqueueToken === undefined
    ? { _id: job._id, enqueueToken: { $exists: false } }
    : { _id: job._id, enqueueToken: job.enqueueToken }

export async function ensureSlackDecisionRetryIndexes(): Promise<void> {
  const resolved = resolveRetryCollection()

  if (resolved) await ensureRetryIndexes(resolved.col, resolved.canIndex)
}

export type ReconcileRetryArgs = Omit<
  SlackDecisionReconcileJob,
  | '_id'
  | 'publishLookupCursor'
  | 'cursorResetCount'
  | 'enqueueToken'
  | 'attempts'
  | 'nextAttemptAt'
  | 'expiresAt'
  | 'updatedAt'
> & { delayMs?: number; session?: ClientSession }

function buildRetryJobSetFields(args: ReconcileRetryArgs, now: number): Doc {
  const effectiveTeamId = args.teamId ?? args.ref.teamId
  const fields: Doc = {
    enqueueToken: randomUUID(),
    attempts: 0,
    requestId: args.requestId,
    sessionId: args.sessionId,
    ownerUserId: args.ownerUserId,
    kind: args.kind ?? 'standard',
    ref: args.ref,
    nextAttemptAt: new Date(now + (args.delayMs ?? RETRY_BASE_DELAY_MS)),
    expiresAt: new Date(now + RETRY_TTL_MS),
    updatedAt: new Date(now),
  }
  const optional = {
    teamId: effectiveTeamId?.length ? effectiveTeamId : undefined,
    question: args.question,
    sensitive: args.sensitive,
    fallbackResolution: args.fallbackResolution,
    correlationId: args.correlationId,
    publishStartedAt: args.publishStartedAt,
    publishRevision: args.publishRevision,
  }

  for (const [key, value] of Object.entries(optional)) {
    if (value !== undefined) fields[key] = value
  }

  return fields
}

export async function enqueueSlackDecisionReconcileRetry(
  args: ReconcileRetryArgs,
): Promise<boolean> {
  if (!args.sessionId.trim() || !args.ownerUserId.trim()) return false
  const resolved = resolveRetryCollection()

  if (!resolved) return false
  if (!args.session) await ensureRetryIndexes(resolved.col, resolved.canIndex)
  await resolved.col.updateOne(
    { _id: reconcileJobId(args.ref, args.requestId) },
    {
      $set: buildRetryJobSetFields(args, Date.now()),
      $unset: { publishLookupCursor: '', cursorResetCount: '' },
    },
    { upsert: true, ...(args.session && { session: args.session }) },
  )

  return true
}

export async function deleteSlackDecisionReconcileJob(id: string): Promise<void> {
  const resolved = resolveRetryCollection()

  if (resolved) await resolved.col.deleteOne({ _id: id })
}

export const eraseSessionSlackDecisionReconcileJobs = (
  sessionId: string,
  session?: ClientSession,
) => reconcileJobs().deleteMany({ sessionId }, session ? { session } : undefined)

export const shouldRetryCardUpdateError = (error: unknown, leaseLost = false): boolean =>
  leaseLost ||
  isSlackCardLockError(error) ||
  isTransientSlackUpdateError(error) ||
  isTransientMongoError(error) ||
  (error instanceof AppError && error.code === 'slack_reconcile_db_error')

export async function queueReconcileRetry(args: ReconcileRetryArgs): Promise<boolean> {
  try {
    return await enqueueSlackDecisionReconcileRetry(args)
  } catch (retryError) {
    logError('slack.decision.reconcile_enqueue_error', retryError, { request_id: args.requestId })

    return false
  }
}
