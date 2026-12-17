import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { updateSlackMessage } from '@/lib/slack/api'

import { isTransientMongoError } from './slack-decision-errors'
import {
  isSlackCardLockError,
  isTransientSlackUpdateError,
  slackCardKey,
  tryClickedResponseUrlFallback,
} from './slack-decision-sync'
import { sameTeam } from './team-data/sign-in-erasure'

import type { SlackCardLeaseGuard } from './slack-decision-sync'
import type { DecisionClosureMeta } from '@/lib/agent/db/closed-input-requests'
import type { SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'
import type { InteractionRepliers } from '@/routes/slack/interaction-replies'
import type { ClientSession } from 'mongodb'

export type SlackDecisionReconcileJobKind = 'standard' | 'orphan_open' | 'orphan_closed'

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
  enqueueToken?: string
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
  deleteMany?: (filter: Record<string, unknown>) => Promise<unknown>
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
      col.createIndex({ teamId: 1 }),
      col.createIndex({ ownerUserId: 1 }),
      col.createIndex({ sessionId: 1 }),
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

export function jobCasFilter(job: SlackDecisionReconcileJob): Record<string, unknown> {
  return job.enqueueToken === undefined
    ? { _id: job._id, enqueueToken: { $exists: false } }
    : { _id: job._id, enqueueToken: job.enqueueToken }
}

/**
 * Durably enqueues an idempotent Slack decision card reconciliation retry in MongoDB
 * (`mexerica_slack_decision_reconcile_jobs`). Stamps a fresh unique `enqueueToken` on every
 * upsert so older sweeps cannot delete or overwrite a recreated job on the same `_id`.
 */
export async function ensureSlackDecisionRetryIndexes(): Promise<void> {
  const resolved = resolveRetryCollection()

  if (!resolved) return
  await ensureRetryIndexes(resolved.col, resolved.canIndex)
}

export async function enqueueSlackDecisionReconcileRetry(args: {
  requestId: string
  sessionId: string
  ownerUserId: string
  teamId?: string
  question?: string
  sensitive?: boolean
  kind?: SlackDecisionReconcileJobKind
  ref: SlackDecisionMessageRef
  fallbackResolution?: DecisionClosureMeta
  delayMs?: number
  session?: ClientSession
}): Promise<boolean> {
  if (!args.sessionId.trim() || !args.ownerUserId.trim()) return false
  const resolved = resolveRetryCollection()

  if (!resolved) return false
  const { col, canIndex } = resolved

  if (!args.session) await ensureRetryIndexes(col, canIndex)
  const now = Date.now()
  const effectiveTeamId = args.teamId ?? args.ref.teamId

  await col.updateOne(
    { _id: reconcileJobId(args.ref, args.requestId) },
    {
      $set: {
        enqueueToken: randomUUID(),
        attempts: 0,
        requestId: args.requestId,
        sessionId: args.sessionId,
        ownerUserId: args.ownerUserId,
        kind: args.kind ?? 'standard',
        ...(effectiveTeamId ? { teamId: effectiveTeamId } : {}),
        ...(args.question !== undefined ? { question: args.question } : {}),
        ...(args.sensitive !== undefined ? { sensitive: args.sensitive } : {}),
        ref: args.ref,
        ...(args.fallbackResolution ? { fallbackResolution: args.fallbackResolution } : {}),
        nextAttemptAt: new Date(now + (args.delayMs ?? RETRY_BASE_DELAY_MS)),
        expiresAt: new Date(now + RETRY_TTL_MS),
        updatedAt: new Date(now),
      },
    },
    { upsert: true, ...(args.session && { session: args.session }) },
  )

  return true
}

export const eraseTeamSlackDecisionReconcileJobs = (teamId: string) =>
  reconcileJobs().deleteMany({
    $or: [{ teamId: sameTeam(teamId) }, { 'ref.teamId': sameTeam(teamId) }],
  })

export const eraseAccountSlackDecisionReconcileJobs = (userId: string) =>
  reconcileJobs().deleteMany({ ownerUserId: userId })

export const eraseSessionSlackDecisionReconcileJobs = (sessionId: string) =>
  reconcileJobs().deleteMany({ sessionId })

export type ReconcileRetryArgs = Parameters<typeof enqueueSlackDecisionReconcileRetry>[0]

export function shouldRetryCardUpdateError(error: unknown, leaseLost = false): boolean {
  return (
    leaseLost ||
    isSlackCardLockError(error) ||
    isTransientSlackUpdateError(error) ||
    isTransientMongoError(error) ||
    (error instanceof AppError && error.code === 'slack_reconcile_db_error')
  )
}

export async function queueReconcileRetry(args: ReconcileRetryArgs): Promise<void> {
  try {
    await enqueueSlackDecisionReconcileRetry(args)
  } catch (retryError) {
    logError('slack.decision.reconcile_enqueue_error', retryError, { request_id: args.requestId })
  }
}

/**
 * Verifies lease ownership before `chat.update`, propagates `lease.signal` to Slack HTTP,
 * and enqueues durable reconciliation if ownership is lost or transport fails retryably.
 */
export async function sendCardWithLeaseGuard(args: {
  lease: SlackCardLeaseGuard
  token: string
  ref: SlackDecisionMessageRef
  text: string
  blocks: unknown[]
  retry: ReconcileRetryArgs
}): Promise<boolean> {
  if (!(await args.lease.verifyLease()) || args.lease.isLost()) {
    await queueReconcileRetry(args.retry)

    return false
  }
  try {
    await updateSlackMessage({
      token: args.token,
      channel: args.ref.channel,
      ts: args.ref.ts,
      text: args.text,
      blocks: args.blocks,
      signal: args.lease.signal,
    })
  } catch (error) {
    if (shouldRetryCardUpdateError(error, args.lease.isLost())) {
      await queueReconcileRetry(args.retry)

      return false
    }
    throw error
  }
  if (args.lease.isLost()) {
    await queueReconcileRetry(args.retry)

    return false
  }

  return true
}

export async function handleVerifiedTargetError(args: {
  error: unknown
  lease: SlackCardLeaseGuard
  isClicked: boolean
  slackWorkspaceId: string
  target: { channel: string; ts: string; teamId: string }
  conversationTeamId: string
  requestId: string
  key: string
  fallbackText: string
  blocks: unknown[]
  repliers: InteractionRepliers
  retryPayload: ReconcileRetryArgs
}): Promise<void> {
  logError('slack.decision.update_error', args.error, {
    slack_workspace_id: args.slackWorkspaceId,
    slack_channel_id: args.target.channel,
    slack_message_ts: args.target.ts,
    request_id: args.requestId,
  })
  const fallback = args.isClicked
    ? await tryClickedResponseUrlFallback({
        error: args.error,
        lease: args.lease,
        slackWorkspaceId: args.slackWorkspaceId,
        channel: args.target.channel,
        teamId: args.target.teamId,
        conversationTeamId: args.conversationTeamId,
        requestId: args.requestId,
        key: args.key,
        fallbackText: args.fallbackText,
        blocks: args.blocks,
        repliers: args.repliers,
      })
    : 'skip'

  if (fallback === 'sent' || fallback === 'revoked') return
  if (fallback === 'retry' || shouldRetryCardUpdateError(args.error, args.lease.isLost())) {
    await queueReconcileRetry(args.retryPayload)
  }
}
