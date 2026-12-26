// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { normalizeAutopilotScope } from './autopilot-settings-policy'
import { autopilotProposals, openOrExpiredSending } from './autopilot-store'

import type { AutopilotDeliveryMode, AutopilotReasonCode } from './autopilot-store'
import type { AutopilotProposalDoc } from './autopilot-types'
import type { Scope } from './proposal-store'

export const AUTOPILOT_AUDIT_OUTCOMES = [
  'sent_assisted',
  'sent_auto',
  'timed_out',
  'refused_busy',
  'refused_stale',
  'refused_privacy',
  'refused_unavailable',
  'refused_duplicate',
  'refused_policy',
  'refused_cooldown',
  'refused_budget',
  'failed_delivery',
] as const
export type AutopilotAuditOutcome = (typeof AUTOPILOT_AUDIT_OUTCOMES)[number]

export type AutopilotAuditDoc = Scope & {
  _id: string
  proposalId: string
  sessionId: string
  lastHumanMessageId: string
  taskTitle: string
  mode: AutopilotDeliveryMode
  outcome: AutopilotAuditOutcome
  reasonCode: AutopilotReasonCode
  detailCode?: string
  messageId?: string
  replyChars?: number
  createdAt: Date
  purgeAt: Date
  event?: never
}

export type AutopilotAuditView = {
  id: string
  proposalId: string
  sessionId: string
  taskTitle: string
  mode: AutopilotDeliveryMode
  outcome: AutopilotAuditOutcome
  reasonCode: AutopilotReasonCode
  detailCode?: string
  messageId?: string
  createdAt: string
}

export const AUTOPILOT_AUDIT_RETENTION_DAYS = 90
export const AUDIT_RETENTION_MS = AUTOPILOT_AUDIT_RETENTION_DAYS * 86_400_000
const SEND_LEASE_MS = 2 * 60_000
const MAX_AUDIT_LISTED = 20

export const autopilotAudit = () =>
  db().collection<AutopilotAuditDoc>('mexerica_berga_autopilot_audit')

export async function setupAutopilotAudit(): Promise<void> {
  await Promise.all([
    autopilotAudit().createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 }),
    autopilotAudit().createIndex({ teamId: 1, userId: 1, createdAt: -1 }),
    autopilotAudit().createIndex({ teamId: 1, userId: 1, proposalId: 1, createdAt: -1 }),
    autopilotAudit().createIndex({ teamId: 1, userId: 1, sessionId: 1, mode: 1, createdAt: -1 }),
  ])
}

export type RecordAutopilotAuditInput = {
  proposalId: string
  sessionId: string
  lastHumanMessageId: string
  taskTitle: string
  mode: AutopilotDeliveryMode
  outcome: AutopilotAuditOutcome
  reasonCode: AutopilotReasonCode
  detailCode?: string
  messageId?: string
  replyChars?: number
}

export async function recordAutopilotAudit(
  scope: Scope,
  input: RecordAutopilotAuditInput,
  now = new Date(),
): Promise<void> {
  const normalized = normalizeAutopilotScope(scope)

  const entry: AutopilotAuditDoc = {
    _id: randomUUID(),
    teamId: normalized.teamId,
    userId: normalized.userId,
    proposalId: input.proposalId,
    sessionId: input.sessionId,
    lastHumanMessageId: input.lastHumanMessageId,
    taskTitle: input.taskTitle,
    mode: input.mode,
    outcome: input.outcome,
    reasonCode: input.reasonCode,
    ...(input.detailCode ? { detailCode: input.detailCode } : {}),
    ...(input.messageId ? { messageId: input.messageId } : {}),
    ...(input.replyChars !== undefined ? { replyChars: input.replyChars } : {}),
    createdAt: now,
    purgeAt: new Date(now.getTime() + AUDIT_RETENTION_MS),
  }

  try {
    await autopilotAudit().insertOne(entry)
  } catch (error) {
    // A timed-out turn has no sentAt receipt. Preserve its cooldown if the audit is lost.
    if (input.mode === 'auto' && input.outcome === 'timed_out') {
      await autopilotProposals().updateOne(
        { ...normalized, _id: input.proposalId, sessionId: input.sessionId },
        { $max: { autoTimedOutAt: now } },
      )
    }
    throw error
  }
}

export async function listAutopilotAudit(
  scope: Scope,
  now = new Date(),
): Promise<AutopilotAuditView[]> {
  const normalized = normalizeAutopilotScope(scope)
  const rows = await autopilotAudit()
    .find({ ...normalized, event: { $exists: false }, purgeAt: { $gt: now } })
    .sort({ createdAt: -1 })
    .limit(MAX_AUDIT_LISTED)
    .toArray()

  return rows.map((row) => ({
    id: row._id,
    proposalId: row.proposalId,
    sessionId: row.sessionId,
    taskTitle: row.taskTitle,
    mode: row.mode,
    outcome: row.outcome,
    reasonCode: row.reasonCode,
    ...(row.detailCode ? { detailCode: row.detailCode } : {}),
    ...(row.messageId ? { messageId: row.messageId } : {}),
    createdAt: row.createdAt.toISOString(),
  }))
}

/**
 * True when an autonomous reply was sent or timed out in-flight for this task since `since`.
 * Checks both the audit log and the proposals store so a best-effort audit failure cannot
 * bypass per-task cooldown.
 */
export async function hasRecentAutoSend(
  scope: Scope,
  sessionId: string,
  since: Date,
): Promise<boolean> {
  const { teamId, userId } = normalizeAutopilotScope(scope)
  const [auditRow, proposalRow] = await Promise.all([
    autopilotAudit().findOne(
      {
        teamId,
        userId,
        sessionId,
        mode: 'auto',
        outcome: { $in: ['sent_auto', 'timed_out'] },
        createdAt: { $gte: since },
      },
      { projection: { _id: 1 } },
    ),
    autopilotProposals().findOne(
      {
        teamId,
        userId,
        sessionId,
        $or: [
          { deliveryMode: 'auto', sentAt: { $gte: since } },
          { autoTimedOutAt: { $gte: since } },
        ],
      },
      { projection: { _id: 1 } },
    ),
  ])

  return auditRow !== null || proposalRow !== null
}

export type SendClaim = { proposal: AutopilotProposalDoc; sendLeaseId: string }

function refuseSendClaim(current: AutopilotProposalDoc | null, now: Date): never {
  if (!current) throw new AppError(404, 'berga_autopilot_missing', 'Diagnostic proposal not found.')
  if (current.status === 'sent')
    throw new AppError(
      409,
      'berga_autopilot_already_sent',
      'A reply was already sent for this proposal.',
    )
  if (current.status === 'sending' && current.sendLeaseUntil && current.sendLeaseUntil > now)
    throw new AppError(
      409,
      'berga_autopilot_sending',
      'A reply is already being sent for this proposal.',
    )
  if (current.purgeAt <= now || current.status === 'stale')
    throw new AppError(409, 'berga_autopilot_stale', 'This proposal is no longer current.')
  if (current.status !== 'open' && current.status !== 'sending')
    throw new AppError(409, 'berga_autopilot_closed', 'Diagnostic proposal is already closed.')
  if (current.verdict !== 'nudge')
    throw new AppError(
      409,
      'berga_autopilot_not_sendable',
      'Open this job to decide directly — it does not have a quick follow-up reply.',
    )

  throw new AppError(
    409,
    'berga_autopilot_sending',
    'A reply is already being sent for this proposal.',
  )
}

/** Atomically claims one send lease for an open nudge proposal (or reclaims an expired lease). */
export async function claimAutopilotSend(
  scope: Scope,
  id: string,
  now = new Date(),
): Promise<SendClaim> {
  const { teamId, userId } = normalizeAutopilotScope(scope)
  const sendLeaseId = randomUUID()
  const sendLeaseUntil = new Date(now.getTime() + SEND_LEASE_MS)
  const claimed = await autopilotProposals().findOneAndUpdate(
    {
      _id: id,
      teamId,
      userId,
      verdict: 'nudge',
      purgeAt: { $gt: now },
      ...openOrExpiredSending(now),
    },
    { $set: { status: 'sending', sendLeaseId, sendLeaseUntil, updatedAt: now } },
    { returnDocument: 'after' },
  )

  if (claimed) return { proposal: claimed, sendLeaseId }
  const current = await autopilotProposals().findOne({ _id: id, teamId, userId })

  refuseSendClaim(current, now)
}

export async function completeAutopilotSend(
  scope: Scope,
  id: string,
  sendLeaseId: string,
  receipt: { messageId: string; mode: AutopilotDeliveryMode; acceptedSuggestion?: boolean },
  now = new Date(),
): Promise<boolean> {
  const { teamId, userId } = normalizeAutopilotScope(scope)
  const updated = await autopilotProposals().updateOne(
    { _id: id, teamId, userId, status: 'sending', sendLeaseId },
    {
      $set: {
        status: 'sent',
        sentAt: now,
        sentMessageId: receipt.messageId,
        deliveryMode: receipt.mode,
        ...(receipt.acceptedSuggestion && { acceptedSuggestion: true }),
        updatedAt: now,
      },
      $unset: { sendLeaseId: '', sendLeaseUntil: '' },
    },
  )

  return updated.modifiedCount === 1
}

export async function releaseAutopilotSend(
  scope: Scope,
  id: string,
  sendLeaseId: string,
  nextStatus: 'open' | 'stale',
  now = new Date(),
): Promise<void> {
  const { teamId, userId } = normalizeAutopilotScope(scope)

  await autopilotProposals().updateOne(
    { _id: id, teamId, userId, status: 'sending', sendLeaseId },
    {
      $set: { status: nextStatus, updatedAt: now },
      $unset: { sendLeaseId: '', sendLeaseUntil: '' },
    },
  )
}
