import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { logEvent } from '@/lib/observability'

import type { ModerationTarget } from './targets'

export const moderationActions = [
  'archive',
  'unpublish_page',
  'suspend_publishing',
  'remove_message',
  'suspend_account',
] as const
export type ModerationAction = (typeof moderationActions)[number]

type Evidence = {
  userId: string
  teamId: string
  reason: string
  excerpt?: string
  target: ModerationTarget
}
type Decision = { action: ModerationAction; at: Date; operator: string }
type Report = {
  _id: ObjectId
  kind: ModerationTarget['kind']
  receivedAt?: Date
  expiresAt: Date
  evidence?: Evidence
  decision?: Decision
  caseLockUntil?: Date
}

const DAY = 86_400_000
const EVIDENCE_DAYS = 30
const DECISION_DAYS = 392

export const moderationReports = () => db().collection<Report>('mexerica_moderation_reports')

let indexes: Promise<unknown> | undefined

function ensureIndexes() {
  indexes ??= Promise.all([
    moderationReports().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    moderationReports().createIndex({ 'evidence.teamId': 1 }),
    moderationReports().createIndex({ 'evidence.userId': 1 }),
    moderationReports().createIndex({ 'evidence.target.accountId': 1 }),
    moderationReports().createIndex({ 'evidence.target.ownerId': 1 }),
    moderationReports().createIndex({ 'evidence.target.conversationId': 1 }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

export async function saveReport(evidence: Evidence, now: Date) {
  await ensureIndexes()
  const id = new ObjectId()

  await moderationReports().insertOne({
    _id: id,
    kind: evidence.target.kind,
    receivedAt: now,
    expiresAt: new Date(now.getTime() + EVIDENCE_DAYS * DAY),
    evidence,
  })

  return id.toHexString()
}

export async function listReports(now: Date, before?: string) {
  const rows = await moderationReports()
    .find(
      {
        evidence: { $exists: true },
        expiresAt: { $gt: now },
        ...(before ? { _id: { $lt: new ObjectId(before) } } : {}),
      },
      { projection: { _id: 1, receivedAt: 1, kind: 1 } },
    )
    .sort({ _id: -1 })
    .limit(31)
    .toArray()

  return {
    reports: rows
      .slice(0, 30)
      .map((row) => ({ id: row._id.toHexString(), kind: row.kind, receivedAt: row.receivedAt })),
    next: rows.length > 30 ? (rows[29]?._id.toHexString() ?? null) : null,
  }
}

const pending = (id: string, now: Date) => ({
  _id: new ObjectId(id),
  evidence: { $exists: true },
  expiresAt: { $gt: now },
})

export async function readReport(id: string, now: Date) {
  return moderationReports().findOne(pending(id, now))
}

export async function decideReport(
  id: string,
  decision: Decision,
  action: (target: ModerationTarget) => Promise<void>,
) {
  const now = decision.at
  const caseLockUntil = new Date(now.getTime() + 60_000)
  const filter = pending(id, now)
  const claim = await moderationReports().findOneAndUpdate(
    { ...filter, $or: [{ caseLockUntil: { $exists: false } }, { caseLockUntil: { $lte: now } }] },
    { $set: { caseLockUntil } },
    { returnDocument: 'after' },
  )

  if (!claim?.evidence) return false
  const claimed = { _id: filter._id, caseLockUntil }

  try {
    await action(claim.evidence.target)
    const updated = await moderationReports().updateOne(claimed, {
      $set: { decision, expiresAt: new Date(now.getTime() + DECISION_DAYS * DAY) },
      $unset: { evidence: '', caseLockUntil: '', receivedAt: '' },
    })

    return updated.matchedCount === 1
  } catch (error) {
    await moderationReports()
      .updateOne(claimed, { $unset: { caseLockUntil: '' } })
      .catch(() => {
        logEvent('warn', 'moderation.case_unlock_failed')
      })
    throw error
  }
}
