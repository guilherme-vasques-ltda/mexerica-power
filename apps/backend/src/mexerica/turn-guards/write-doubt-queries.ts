import { ObjectId } from 'mongodb'

import { canReadVerifyDoubt } from './write-doubt-scope'
import {
  activeExclusionsForSession,
  closedExpiry,
  doubtExpiry,
  enforceDoubtCap,
  isTestDoubleMissingDbCollection,
  toDoubtSummary,
  writeStepGuards,
} from './write-doubt-store-core'
import { MAX_DOUBTS_PER_SESSION, MAX_PROMPT_DOUBTS } from './write-doubt-types'

import type { WriteStepGuardCollection } from './write-doubt-store-core'
import type { WriteDoubtReason, WriteDoubtSettlement, WriteDoubtSummary } from './write-doubt-types'

export type ReconcileOrphansOptions = {
  excludeTurnKeys?: readonly string[]
  excludeToolCallIds?: readonly string[]
  now?: Date
}

const doubtSet = (reason: WriteDoubtReason, now: Date) => ({
  state: 'doubt' as const,
  doubtReason: reason,
  doubtedAt: now,
  updatedAt: now,
  expiresAt: doubtExpiry(now),
})

const settledSet = (settlement: WriteDoubtSettlement, now: Date, actorUserId?: string) => ({
  state: 'settled' as const,
  settlement,
  settledAt: now,
  ...(actorUserId ? { settledByUserId: actorUserId } : {}),
  updatedAt: now,
  expiresAt: closedExpiry(now),
})

export async function promoteStepToDoubt(
  teamId: string,
  sessionId: string,
  toolCallId: string,
  reason: WriteDoubtReason,
  col: WriteStepGuardCollection = writeStepGuards(),
): Promise<void> {
  if (isTestDoubleMissingDbCollection(col)) return
  const now = new Date()
  const res = await col.updateOne(
    { teamId, sessionId, toolCallId, state: 'open' },
    { $set: doubtSet(reason, now) },
  )

  if (res.modifiedCount > 0) await enforceDoubtCap(teamId, sessionId, now, col)
}

export async function promoteTurnOpenStepsToDoubt(
  teamId: string,
  sessionId: string,
  turnKey: string,
  reason: WriteDoubtReason,
  col: WriteStepGuardCollection = writeStepGuards(),
): Promise<number> {
  if (isTestDoubleMissingDbCollection(col)) return 0
  const now = new Date()

  await col.updateMany(
    { teamId, sessionId, turnKey, state: 'waiting_approval' },
    { $set: { state: 'closed', updatedAt: now, expiresAt: closedExpiry(now) } },
  )
  const res = await col.updateMany(
    { teamId, sessionId, turnKey, state: 'open' },
    { $set: doubtSet(reason, now) },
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
  if (isTestDoubleMissingDbCollection(col)) return 0
  const res = await col.updateMany(
    { teamId, sessionId, state: 'open' },
    { $set: doubtSet(reason, now) },
  )

  if (res.modifiedCount > 0) await enforceDoubtCap(teamId, sessionId, now, col)

  return res.modifiedCount
}

export async function reconcileOrphanedOpenSteps(
  teamId: string,
  sessionId: string,
  currentTurnKey: string,
  col: WriteStepGuardCollection = writeStepGuards(),
  options: ReconcileOrphansOptions = {},
): Promise<number> {
  if (isTestDoubleMissingDbCollection(col)) return 0
  const now = options.now ?? new Date()
  const live = activeExclusionsForSession(sessionId)
  const excludedTurns = [
    ...new Set([currentTurnKey, ...live.turnKeys, ...(options.excludeTurnKeys ?? [])]),
  ]
  const excludedCalls = [...new Set([...live.toolCallIds, ...(options.excludeToolCallIds ?? [])])]
  const res = await col.updateMany(
    {
      teamId,
      sessionId,
      state: 'open',
      turnKey: { $nin: excludedTurns },
      ...(excludedCalls.length > 0 ? { toolCallId: { $nin: excludedCalls } } : {}),
    },
    { $set: doubtSet('crash_or_restart', now) },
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
  if (isTestDoubleMissingDbCollection(col)) return []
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
  if (isTestDoubleMissingDbCollection(col)) return null
  const doc = await col.findOne(
    { teamId, sessionId, state: 'doubt', canonicalTool },
    { sort: { doubtedAt: -1, startedAt: -1 } },
  )

  return doc?.state === 'doubt' ? toDoubtSummary(doc) : null
}

export async function markReadCheckObserved(
  teamId: string,
  sessionId: string,
  turnKey: string,
  readTool: string,
  col: WriteStepGuardCollection = writeStepGuards(),
): Promise<void> {
  if (isTestDoubleMissingDbCollection(col)) return
  const doubts = await col
    .find({ teamId, sessionId, state: 'doubt' })
    .sort({ doubtedAt: -1, startedAt: -1 })
    .limit(MAX_DOUBTS_PER_SESSION)
    .toArray()
  const matchingCallIds = doubts
    .filter((doc) => canReadVerifyDoubt(readTool, doc.canonicalTool))
    .map((doc) => doc.toolCallId)

  if (matchingCallIds.length === 0) return
  const now = new Date()

  await col.updateMany(
    { teamId, sessionId, state: 'doubt', toolCallId: { $in: matchingCallIds } },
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
): Promise<boolean> {
  if (isTestDoubleMissingDbCollection(col)) return false
  const idFilter = ObjectId.isValid(doubtId)
    ? new ObjectId(doubtId)
    : (doubtId as unknown as ObjectId)
  const res = await col.updateOne(
    { _id: idFilter, teamId, sessionId, state: 'doubt' },
    { $set: settledSet(settlement, new Date(), actorUserId) },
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
): Promise<number> {
  if (isTestDoubleMissingDbCollection(col)) return 0
  const res = await col.updateMany(
    { teamId, sessionId, state: 'doubt', canonicalTool },
    { $set: settledSet(settlement, new Date(), actorUserId) },
  )

  return res.modifiedCount
}

export async function settleVerifiedDoubtsOnCleanFinish(
  teamId: string,
  sessionId: string,
  turnKey: string,
  retriedTools: ReadonlySet<string>,
  col: WriteStepGuardCollection = writeStepGuards(),
): Promise<number> {
  if (isTestDoubleMissingDbCollection(col)) return 0
  const res = await col.updateMany(
    {
      teamId,
      sessionId,
      state: 'doubt',
      readVerifiedInTurnKey: turnKey,
      ...(retriedTools.size > 0 ? { canonicalTool: { $nin: [...retriedTools] } } : {}),
    },
    { $set: settledSet('verified_not_retried', new Date()) },
  )

  return res.modifiedCount
}

export async function hasBlockingWriteDoubts(
  teamId: string,
  sessionId: string,
  col: WriteStepGuardCollection = writeStepGuards(),
): Promise<boolean> {
  if (isTestDoubleMissingDbCollection(col)) return false
  const doc = await col.findOne({ teamId, sessionId, state: { $in: ['open', 'doubt'] } })

  return Boolean(doc && (doc.state === 'open' || doc.state === 'doubt'))
}
