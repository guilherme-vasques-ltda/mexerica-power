// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash, randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import type { Scope } from './proposal-store'

export const AUTOPILOT_VERDICTS = ['nudge', 'needs_user', 'finished'] as const
export type AutopilotVerdict = (typeof AUTOPILOT_VERDICTS)[number]

export const AUTOPILOT_REASON_CODES = [
  'awaiting_confirmation',
  'transient_failure',
  'needs_decision',
  'completed',
  'unclear',
] as const
export type AutopilotReasonCode = (typeof AUTOPILOT_REASON_CODES)[number]

export const AUTOPILOT_CONFIDENCES = ['high', 'medium', 'low'] as const
export type AutopilotConfidence = (typeof AUTOPILOT_CONFIDENCES)[number]

export type AutopilotProposalStatus =
  'analyzing' | 'open' | 'sending' | 'sent' | 'dismissed' | 'stale' | 'no_action'

export type AutopilotDeliveryMode = 'assisted' | 'auto'

export type AutopilotProposalDoc = Scope & {
  _id: string
  sessionId: string
  lastHumanMessageId: string
  taskTitle: string
  status: AutopilotProposalStatus
  verdict?: AutopilotVerdict
  reasonCode: AutopilotReasonCode
  summary: string
  suggestedReply?: string
  confidence?: AutopilotConfidence
  analyzedAt: Date
  updatedAt: Date
  purgeAt: Date
  leaseId?: string
  leaseUntil?: Date
  sendLeaseId?: string
  sendLeaseUntil?: Date
  sentAt?: Date
  sentMessageId?: string
  deliveryMode?: AutopilotDeliveryMode
}

export type AutopilotProposalView = {
  id: string
  sessionId: string
  taskTitle: string
  verdict: Exclude<AutopilotVerdict, 'finished'>
  reasonCode: AutopilotReasonCode
  summary: string
  suggestedReply?: string
  confidence: AutopilotConfidence
  analyzedAt: string
}

export type AutopilotClassification = {
  verdict: AutopilotVerdict
  reasonCode: AutopilotReasonCode
  summary: string
  suggestedReply?: string
  confidence: AutopilotConfidence
}

const DAY_MS = 86_400_000
const RETENTION_MS = 30 * DAY_MS
const ANALYSIS_LEASE_MS = 2 * 60_000
const DUPLICATE_KEY = 11000
const MAX_LISTED = 20

export const autopilotProposals = () =>
  db().collection<AutopilotProposalDoc>('mexerica_berga_autopilot_proposals')

/** Deterministic key per member, team, task and latest human turn so rescans never duplicate. */
export function autopilotProposalId(
  scope: Scope,
  sessionId: string,
  lastHumanMessageId: string,
): string {
  return createHash('sha256')
    .update(JSON.stringify([scope.teamId, scope.userId, sessionId, lastHumanMessageId]))
    .digest('hex')
}

export const openOrExpiredSending = (now: Date) => ({
  $or: [{ status: 'open' as const }, { status: 'sending' as const, sendLeaseUntil: { $lte: now } }],
})

const isActionableStatus = (doc: Pick<AutopilotProposalDoc, 'status' | 'sendLeaseUntil'>, now: Date) =>
  doc.status === 'open' ||
  (doc.status === 'sending' && (!doc.sendLeaseUntil || doc.sendLeaseUntil <= now))

export async function setupAutopilot(): Promise<void> {
  await Promise.all([
    autopilotProposals().createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 }),
    autopilotProposals().createIndex({ teamId: 1, userId: 1, status: 1, updatedAt: -1 }),
  ])
}

/** IDs from `ids` that already have a live, dismissed or active-lease record. */
export async function existingAutopilotIds(
  scope: Scope,
  ids: string[],
  now = new Date(),
): Promise<Set<string>> {
  if (!ids.length) return new Set()
  const rows = await autopilotProposals()
    .find(
      {
        teamId: scope.teamId,
        userId: scope.userId,
        _id: { $in: ids },
        purgeAt: { $gt: now },
        $or: [{ status: { $ne: 'analyzing' } }, { status: 'analyzing', leaseUntil: { $gt: now } }],
      },
      { projection: { _id: 1 } },
    )
    .toArray()

  return new Set(rows.map((row) => row._id))
}

export type AutopilotClaim =
  { id: string; claimed: true; leaseId: string } | { id: string; claimed: false }

/** Atomically reserves one `(sessionId, lastHumanMessageId)` diagnosis for this caller. */
export async function claimAutopilotAnalysis(
  scope: Scope,
  input: { sessionId: string; lastHumanMessageId: string; taskTitle: string },
  now = new Date(),
): Promise<AutopilotClaim> {
  const id = autopilotProposalId(scope, input.sessionId, input.lastHumanMessageId)
  const leaseId = randomUUID()
  const leaseUntil = new Date(now.getTime() + ANALYSIS_LEASE_MS)
  const purgeAt = new Date(now.getTime() + RETENTION_MS)
  const reclaimed = await autopilotProposals().updateOne(
    {
      _id: id,
      teamId: scope.teamId,
      userId: scope.userId,
      status: 'analyzing',
      leaseUntil: { $lte: now },
    },
    { $set: { taskTitle: input.taskTitle, leaseId, leaseUntil, updatedAt: now, purgeAt } },
  )

  if (reclaimed.modifiedCount === 1) return { id, claimed: true, leaseId }
  try {
    await autopilotProposals().insertOne({
      _id: id,
      teamId: scope.teamId,
      userId: scope.userId,
      sessionId: input.sessionId,
      lastHumanMessageId: input.lastHumanMessageId,
      taskTitle: input.taskTitle,
      status: 'analyzing',
      reasonCode: 'unclear',
      summary: '',
      analyzedAt: now,
      updatedAt: now,
      purgeAt,
      leaseId,
      leaseUntil,
    })

    return { id, claimed: true, leaseId }
  } catch (error) {
    if ((error as { code?: number }).code === DUPLICATE_KEY) return { id, claimed: false }
    throw error
  }
}

export async function finishAutopilotAnalysis(
  scope: Scope,
  id: string,
  leaseId: string,
  result: AutopilotClassification,
  now = new Date(),
): Promise<boolean> {
  const status: AutopilotProposalStatus = result.verdict === 'finished' ? 'no_action' : 'open'
  const purgeAt = new Date(now.getTime() + RETENTION_MS)
  const updated = await autopilotProposals().updateOne(
    {
      _id: id,
      teamId: scope.teamId,
      userId: scope.userId,
      status: 'analyzing',
      leaseId,
      leaseUntil: { $gt: now },
    },
    {
      $set: {
        status,
        verdict: result.verdict,
        reasonCode: result.reasonCode,
        summary: result.summary,
        ...(result.verdict === 'nudge' && result.suggestedReply
          ? { suggestedReply: result.suggestedReply }
          : {}),
        confidence: result.confidence,
        analyzedAt: now,
        updatedAt: now,
        purgeAt,
      },
      $unset: { leaseUntil: '', leaseId: '' },
    },
  )

  return updated.modifiedCount === 1
}

export async function abortAutopilotAnalysis(scope: Scope, id: string, leaseId: string): Promise<void> {
  await autopilotProposals().deleteOne({
    _id: id,
    teamId: scope.teamId,
    userId: scope.userId,
    status: 'analyzing',
    leaseId,
  })
}

export async function listOpenAutopilotDocs(scope: Scope, now = new Date()): Promise<AutopilotProposalDoc[]> {
  return autopilotProposals()
    .find({ teamId: scope.teamId, userId: scope.userId, ...openOrExpiredSending(now), purgeAt: { $gt: now } })
    .sort({ analyzedAt: -1 })
    .limit(MAX_LISTED)
    .toArray()
}

export async function markAutopilotStale(scope: Scope, ids: string[], now = new Date()): Promise<void> {
  if (!ids.length) return
  await autopilotProposals().updateMany(
    { _id: { $in: ids }, teamId: scope.teamId, userId: scope.userId, ...openOrExpiredSending(now) },
    { $set: { status: 'stale', updatedAt: now }, $unset: { sendLeaseId: '', sendLeaseUntil: '' } },
  )
}

export function toAutopilotView(doc: AutopilotProposalDoc, now = new Date()): AutopilotProposalView | null {
  if (!isActionableStatus(doc, now) || !doc.verdict || doc.verdict === 'finished') return null

  return {
    id: doc._id,
    sessionId: doc.sessionId,
    taskTitle: doc.taskTitle,
    verdict: doc.verdict,
    reasonCode: doc.reasonCode,
    summary: doc.summary,
    ...(doc.verdict === 'nudge' && doc.suggestedReply ? { suggestedReply: doc.suggestedReply } : {}),
    confidence: doc.confidence ?? 'low',
    analyzedAt: doc.analyzedAt.toISOString(),
  }
}

export async function dismissAutopilotProposal(scope: Scope, id: string, now = new Date()): Promise<{ ok: true }> {
  const filter = { _id: id, teamId: scope.teamId, userId: scope.userId }
  const current = await autopilotProposals().findOne(filter, { projection: { status: 1, sendLeaseUntil: 1 } })

  if (!current) throw new AppError(404, 'berga_autopilot_missing', 'Diagnostic proposal not found.')
  if (!isActionableStatus(current, now))
    throw new AppError(409, 'berga_autopilot_closed', 'Diagnostic proposal is already closed.')
  const updated = await autopilotProposals().updateOne(
    { ...filter, ...openOrExpiredSending(now) },
    { $set: { status: 'dismissed', updatedAt: now }, $unset: { sendLeaseId: '', sendLeaseUntil: '' } },
  )

  if (updated.modifiedCount !== 1)
    throw new AppError(409, 'berga_autopilot_closed', 'Diagnostic proposal is already closed.')

  return { ok: true }
}
