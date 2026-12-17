import {
  activeExclusionsForSession,
  closedExpiry,
  doubtExpiry,
  enforceDoubtCap,
  isDatabaseDisconnectedError,
  markToolInFlight,
  registerActiveTurn,
  unmarkToolInFlight,
  unregisterActiveTurn,
  writeStepGuards,
} from './write-doubt-store-core'
import { MAX_OPEN_STEPS_PER_SESSION } from './write-doubt-types'

import type { WriteStepGuardCollection, WriteStepInput } from './write-doubt-store-core'

export {
  activeExclusionsForSession,
  isDatabaseDisconnectedError,
  markToolInFlight,
  registerActiveTurn,
  unmarkToolInFlight,
  unregisterActiveTurn,
  writeStepGuards,
}
export type { WriteStepGuardCollection, WriteStepInput }
export {
  findMatchingDoubt,
  hasBlockingWriteDoubts,
  listOpenDoubts,
  markReadCheckObserved,
  promoteSessionOpenStepsToDoubt,
  promoteStepToDoubt,
  promoteTurnOpenStepsToDoubt,
  reconcileOrphanedOpenSteps,
  settleDoubt,
  settleMatchingDoubtsForTool,
  settleVerifiedDoubtsOnCleanFinish,
} from './write-doubt-queries'
export type { ReconcileOrphansOptions } from './write-doubt-queries'

export async function setupWriteDoubtIndexes(
  col: WriteStepGuardCollection = writeStepGuards(),
): Promise<void> {
  await Promise.all([
    col.createIndex(
      { teamId: 1, sessionId: 1, toolCallId: 1 },
      { unique: true, name: 'write_step_guards_call_unique' },
    ),
    col.createIndex(
      { teamId: 1, sessionId: 1, state: 1, canonicalTool: 1, startedAt: 1 },
      {
        partialFilterExpression: { state: { $in: ['waiting_approval', 'open', 'doubt'] } },
        name: 'write_step_guards_active_lookup',
      },
    ),
    col.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'write_step_guards_ttl' }),
  ])
}

export async function markWaitingApproval(
  input: WriteStepInput,
  col: WriteStepGuardCollection = writeStepGuards(),
): Promise<void> {
  const now = input.now ?? new Date()
  const key = { teamId: input.teamId, sessionId: input.sessionId, toolCallId: input.toolCallId }
  const existing = await col.findOne(key)

  if (existing) {
    if (existing.state === 'open') {
      await col.updateOne(
        { ...key, state: 'open' },
        {
          $set: {
            state: 'waiting_approval',
            updatedAt: now,
            expiresAt: closedExpiry(now),
          },
        },
      )
    }

    return
  }
  const activeCount = await col.countDocuments({
    teamId: input.teamId,
    sessionId: input.sessionId,
    state: { $in: ['waiting_approval', 'open'] },
  })

  if (activeCount >= MAX_OPEN_STEPS_PER_SESSION) return
  await col.updateOne(
    key,
    {
      $setOnInsert: {
        ...key,
        turnKey: input.turnKey,
        canonicalTool: input.canonicalTool,
        displayName: input.displayName,
        ...(input.toolKind ? { toolKind: input.toolKind } : {}),
        inputHash: input.inputHash,
        argSummary: input.argSummary,
        state: 'waiting_approval',
        startedAt: now,
        updatedAt: now,
        expiresAt: closedExpiry(now),
      },
    },
    { upsert: true },
  )
}

export async function recordOpenWriteStep(
  input: WriteStepInput,
  options: { fromApproval?: boolean; inProgress?: boolean } = {},
  col: WriteStepGuardCollection = writeStepGuards(),
): Promise<boolean> {
  const now = input.now ?? new Date()
  const key = { teamId: input.teamId, sessionId: input.sessionId, toolCallId: input.toolCallId }
  const existing = await col.findOne(key)

  if (existing) {
    const canOpenWaiting =
      existing.state === 'waiting_approval' && (options.fromApproval || options.inProgress)

    if (existing.state !== 'open' && !canOpenWaiting) return false
    await col.updateOne(
      { ...key, state: existing.state },
      {
        $set: {
          state: 'open',
          canonicalTool: input.canonicalTool,
          displayName: input.displayName,
          ...(input.argSummary || !existing.argSummary
            ? { inputHash: input.inputHash, argSummary: input.argSummary }
            : {}),
          updatedAt: now,
          expiresAt: closedExpiry(now),
          ...(canOpenWaiting ? { startedAt: now } : {}),
        },
      },
    )

    return true
  }
  const openCount = await col.countDocuments({
    teamId: input.teamId,
    sessionId: input.sessionId,
    state: { $in: ['waiting_approval', 'open'] },
  })

  if (openCount >= MAX_OPEN_STEPS_PER_SESSION) return false
  await col.updateOne(
    key,
    {
      $setOnInsert: {
        ...key,
        turnKey: input.turnKey,
        canonicalTool: input.canonicalTool,
        displayName: input.displayName,
        ...(input.toolKind ? { toolKind: input.toolKind } : {}),
        inputHash: input.inputHash,
        argSummary: input.argSummary,
        state: 'open',
        startedAt: now,
        updatedAt: now,
        expiresAt: closedExpiry(now),
      },
    },
    { upsert: true },
  )

  return true
}

export async function discardUnstartedStep(
  teamId: string,
  sessionId: string,
  toolCallId: string,
  col: WriteStepGuardCollection = writeStepGuards(),
  now = new Date(),
): Promise<void> {
  await col.updateOne(
    { teamId, sessionId, toolCallId, state: 'waiting_approval' },
    { $set: { state: 'closed', updatedAt: now, expiresAt: closedExpiry(now) } },
  )
}

export async function closeWriteStep(
  teamId: string,
  sessionId: string,
  toolCallId: string,
  options: { outcomeUnknown?: boolean; fallback?: WriteStepInput; now?: Date } = {},
  col: WriteStepGuardCollection = writeStepGuards(),
): Promise<void> {
  const now = options.now ?? new Date()

  if (options.outcomeUnknown) {
    const res = await col.updateOne(
      { teamId, sessionId, toolCallId, state: { $in: ['waiting_approval', 'open'] } },
      {
        $set: {
          state: 'doubt',
          doubtReason: 'connector_outcome_unknown',
          doubtedAt: now,
          updatedAt: now,
          expiresAt: doubtExpiry(now),
        },
      },
    )

    if (res.matchedCount === 0 && options.fallback) {
      await col.updateOne(
        { teamId, sessionId, toolCallId },
        {
          $setOnInsert: {
            teamId,
            sessionId,
            toolCallId,
            turnKey: options.fallback.turnKey,
            canonicalTool: options.fallback.canonicalTool,
            displayName: options.fallback.displayName,
            ...(options.fallback.toolKind ? { toolKind: options.fallback.toolKind } : {}),
            inputHash: options.fallback.inputHash,
            argSummary: options.fallback.argSummary,
            state: 'doubt',
            doubtReason: 'connector_outcome_unknown',
            startedAt: now,
            doubtedAt: now,
            updatedAt: now,
            expiresAt: doubtExpiry(now),
          },
        },
        { upsert: true },
      )
    }
    await enforceDoubtCap(teamId, sessionId, now, col)

    return
  }
  await col.updateOne(
    {
      teamId,
      sessionId,
      toolCallId,
      $or: [
        { state: { $in: ['waiting_approval', 'open'] } },
        { state: 'doubt', doubtReason: 'crash_or_restart' },
      ],
    },
    { $set: { state: 'closed', updatedAt: now, expiresAt: closedExpiry(now) } },
  )
}
