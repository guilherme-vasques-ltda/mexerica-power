import { ObjectId } from 'mongodb'

import {
  closedExpiry,
  doubtExpiry,
  enforceDoubtCap,
  toDoubtSummary,
  writeStepGuards,
} from './write-doubt-store-core'
import { MAX_PROMPT_DOUBTS } from './write-doubt-types'

import type { WriteStepGuardCollection } from './write-doubt-store-core'
import type { WriteDoubtReason, WriteDoubtSettlement, WriteDoubtSummary } from './write-doubt-types'

export async function promoteStepToDoubt(
  teamId: string,
  sessionId: string,
  toolCallId: string,
  reason: WriteDoubtReason,
  col: WriteStepGuardCollection = writeStepGuards(),
  now = new Date(),
): Promise<void> {
  const res = await col.updateOne(
    { teamId, sessionId, toolCallId, state: 'open' },
    {
      $set: {
        state: 'doubt',
        doubtReason: reason,
        doubtedAt: now,
        updatedAt: now,
        expiresAt: doubtExpiry(now),
      },
    },
  )

  if (res.modifiedCount > 0) await enforceDoubtCap(teamId, sessionId, now, col)
}

export async function promoteTurnOpenStepsToDoubt(
  teamId: string,
  sessionId: string,
  turnKey: string,
  reason: WriteDoubtReason,
  col: WriteStepGuardCollection = writeStepGuards(),
  now = new Date(),
): Promise<number> {
  await col.updateMany(
    { teamId, sessionId, turnKey, state: 'waiting_approval' },
    { $set: { state: 'closed', updatedAt: now, expiresAt: closedExpiry(now) } },
  )
  const res = await col.updateMany(
    { teamId, sessionId, turnKey, state: 'open' },
    {
      $set: {
        state: 'doubt',
        doubtReason: reason,
        doubtedAt: now,
        updatedAt: now,
        expiresAt: doubtExpiry(now),
      },
    },
  )

  if (res.modifiedCount > 0) await enforceDoubtCap(teamId, sessionId, now, col)

  return res.modifiedCount
}

export async function promoteSessionOpenStepsToDoubt(
  teamId: string,
  sessionId: string,
  reason: WriteDoubtReason,
  col: WriteStepGuardCollection = writeStepGuards(),
  now = new Date(),
): Promise<number> {
  const res = await col.updateMany(
    { teamId, sessionId, state: 'open' },
    {
      $set: {
        state: 'doubt',
        doubtReason: reason,
        doubtedAt: now,
        updatedAt: now,
        expiresAt: doubtExpiry(now),
      },
    },
  )

  if (res.modifiedCount > 0) await enforceDoubtCap(teamId, sessionId, now, col)

  return res.modifiedCount
}

export async function reconcileOrphanedOpenSteps(
  teamId: string,
  sessionId: string,
  currentTurnKey: string,
  col: WriteStepGuardCollection = writeStepGuards(),
  now = new Date(),
): Promise<number> {
  const res = await col.updateMany(
    { teamId, sessionId, state: 'open', turnKey: { $ne: currentTurnKey } },
    {
      $set: {
        state: 'doubt',
        doubtReason: 'crash_or_restart',
        doubtedAt: now,
        updatedAt: now,
        expiresAt: doubtExpiry(now),
      },
    },
  )

  if (res.modifiedCount > 0) await enforceDoubtCap(teamId, sessionId, now, col)

  return res.modifiedCount
}

export async function listOpenDoubts(
  teamId: string,
  sessionId: string,
  limit = MAX_PROMPT_DOUBTS,
  col: WriteStepGuardCollection = writeStepGuards(),
): Promise<WriteDoubtSummary[]> {
  const docs = await col
    .find({ teamId, sessionId, state: 'doubt' })
    .sort({ doubtedAt: -1, startedAt: -1 })
    .limit(limit)
    .toArray()

  return docs.map(toDoubtSummary)
}

export async function findMatchingDoubt(
  teamId: string,
  sessionId: string,
  canonicalTool: string,
  col: WriteStepGuardCollection = writeStepGuards(),
): Promise<WriteDoubtSummary | null> {
  const doc = await col.findOne(
    { teamId, sessionId, state: 'doubt', canonicalTool },
    { sort: { doubtedAt: -1, startedAt: -1 } },
  )

  return doc && doc.state === 'doubt' ? toDoubtSummary(doc) : null
}

export async function markReadCheckObserved(
  teamId: string,
  sessionId: string,
  turnKey: string,
  readTool: string,
  col: WriteStepGuardCollection = writeStepGuards(),
  now = new Date(),
): Promise<void> {
  await col.updateMany(
    { teamId, sessionId, state: 'doubt' },
    {
      $set: {
        readVerifiedInTurnKey: turnKey,
        readVerifiedAt: now,
        readVerifiedByTool: readTool,
        updatedAt: now,
      },
    },
  )
}

export async function settleDoubt(
  teamId: string,
  sessionId: string,
  doubtId: string,
  settlement: WriteDoubtSettlement,
  actorUserId?: string,
  col: WriteStepGuardCollection = writeStepGuards(),
  now = new Date(),
): Promise<boolean> {
  const idFilter = ObjectId.isValid(doubtId)
    ? new ObjectId(doubtId)
    : (doubtId as unknown as ObjectId)
  const res = await col.updateOne(
    { _id: idFilter, teamId, sessionId, state: 'doubt' },
    {
      $set: {
        state: 'settled',
        settlement,
        settledAt: now,
        ...(actorUserId ? { settledByUserId: actorUserId } : {}),
        updatedAt: now,
        expiresAt: closedExpiry(now),
      },
    },
  )

  return res.modifiedCount > 0
}

export async function settleMatchingDoubtsForTool(
  teamId: string,
  sessionId: string,
  canonicalTool: string,
  settlement: WriteDoubtSettlement,
  actorUserId?: string,
  col: WriteStepGuardCollection = writeStepGuards(),
  now = new Date(),
): Promise<number> {
  const res = await col.updateMany(
    { teamId, sessionId, state: 'doubt', canonicalTool },
    {
      $set: {
        state: 'settled',
        settlement,
        settledAt: now,
        ...(actorUserId ? { settledByUserId: actorUserId } : {}),
        updatedAt: now,
        expiresAt: closedExpiry(now),
      },
    },
  )

  return res.modifiedCount
}

export async function settleVerifiedDoubtsOnCleanFinish(
  teamId: string,
  sessionId: string,
  turnKey: string,
  retriedTools: ReadonlySet<string>,
  col: WriteStepGuardCollection = writeStepGuards(),
  now = new Date(),
): Promise<number> {
  const res = await col.updateMany(
    {
      teamId,
      sessionId,
      state: 'doubt',
      readVerifiedInTurnKey: turnKey,
      ...(retriedTools.size > 0 ? { canonicalTool: { $nin: [...retriedTools] } } : {}),
    },
    {
      $set: {
        state: 'settled',
        settlement: 'verified_not_retried',
        settledAt: now,
        updatedAt: now,
        expiresAt: closedExpiry(now),
      },
    },
  )

  return res.modifiedCount
}

export async function hasBlockingWriteDoubts(
  teamId: string,
  sessionId: string,
  col: WriteStepGuardCollection = writeStepGuards(),
): Promise<boolean> {
  const doc = await col.findOne({ teamId, sessionId, state: { $in: ['open', 'doubt'] } })

  return Boolean(doc && (doc.state === 'open' || doc.state === 'doubt'))
}
