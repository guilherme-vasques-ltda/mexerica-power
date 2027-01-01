// Workflows (MEP-1389): the conditional update shared by every run transition.
import { AppError } from '@/lib/errors'
import { agentWrittenMark } from '@/mexerica/own-request/agent-written'

import { preserveStepReads } from './after-read'
import { CONFIRMATION_REASON } from './confirmation/model'
import { workflowRuns } from './store'

import type { ConfirmationDeadlineNotice } from './confirmation/deadline'
import type { ConfirmationReceipt } from './confirmation/model'
import type { RunState } from './machine'
import type { StageReceipt } from './receipts'
import type { RepairState } from './repair/types'
import type { WorkflowRun } from './store'
import type { LoopVerdictRecord } from '@/mexerica/loops/verdict'
import type { UpdateFilter } from 'mongodb'

type TransitionExtra = Pick<WorkflowRun, 'lastOutputOrigin' | 'lastVerdictOrigin'> & {
  failureExcerpt?: NonNullable<WorkflowRun['failureExcerpt']>
  tokens?: number
  lastOutput?: string
  lastOutputStage?: string
  receipts?: StageReceipt[]
  confirmationReceipts?: ConfirmationReceipt[]
  confirmationDeadlineNotice?: ConfirmationDeadlineNotice
  lastVerdict?: LoopVerdictRecord | null
  repair?: RepairState
  askedByOthers?: true
  agentWritten?: true
}

/** On a run a person moves on: whether they are not the workflow's creator, or an Agent did it as them. */
export const movedBy = (
  run: WorkflowRun,
  userId?: string,
): { askedByOthers?: true; agentWritten?: true } => ({
  ...(userId && userId !== run.definitionSnapshot.createdBy ? { askedByOthers: true } : {}),
  ...agentWrittenMark(),
})

export function transitionUpdate(
  state: RunState,
  now: Date,
  extra: TransitionExtra = {},
): UpdateFilter<WorkflowRun> {
  const set: Record<string, unknown> = {
    status: state.status,
    stageIndex: state.stageIndex,
    attempt: state.attempt,
    stageStartedAt: state.stageStartedAt,
    idempotencyKey: state.idempotencyKey,
    completedEffects: state.completedEffects,
    history: state.history,
    updatedAt: now,
    ...(state.stageDeadlineAt === null ? {} : { stageDeadlineAt: state.stageDeadlineAt }),
    ...(state.reason === null ? {} : { reason: state.reason }),
    ...(state.endedAt === null ? {} : { endedAt: state.endedAt }),
    ...(state.expireAt === null ? {} : { expireAt: state.expireAt }),
    ...(state.pendingEffectKey === null ? {} : { pendingEffectKey: state.pendingEffectKey }),
    ...(state.notBefore === null ? {} : { notBefore: state.notBefore }),
    ...(state.round === undefined ? {} : { round: state.round }),
    ...(state.cancelledStage ? { cancelledStage: state.cancelledStage } : {}),
    ...(state.failure ? { failure: state.failure } : {}),
    ...(state.setAside ? { setAside: state.setAside } : {}),
    ...(state.stepBots ? { stepBots: state.stepBots } : {}),
    ...(typeof state.guidance === 'string' ? { guidance: state.guidance } : {}),
    ...(extra.tokens === undefined ? {} : { tokens: extra.tokens }),
    ...(extra.failureExcerpt ? { failureExcerpt: extra.failureExcerpt } : {}),
    ...(extra.lastOutput === undefined ? {} : { lastOutput: extra.lastOutput }),
    ...(extra.lastOutputStage === undefined ? {} : { lastOutputStage: extra.lastOutputStage }),
    ...(extra.lastOutputOrigin ? { lastOutputOrigin: extra.lastOutputOrigin } : {}),
    ...(extra.receipts ? { receipts: extra.receipts } : {}),
    ...(extra.confirmationReceipts ? { confirmationReceipts: extra.confirmationReceipts } : {}),
    ...(extra.confirmationDeadlineNotice && {
      confirmationDeadlineNotices: [extra.confirmationDeadlineNotice],
    }),
    ...(extra.lastVerdict ? { lastVerdict: extra.lastVerdict } : {}),
    ...(extra.lastVerdictOrigin ? { lastVerdictOrigin: extra.lastVerdictOrigin } : {}),
    ...(extra.repair === undefined ? {} : { repair: extra.repair }),
    ...(extra.askedByOthers ? { askedByOthers: true } : {}),
    ...(extra.agentWritten ? { agentWritten: true } : {}),
  }
  const unset: Record<string, ''> = {}

  if (extra.lastOutput !== undefined && !extra.lastOutputOrigin) unset.lastOutputOrigin = ''
  if (extra.lastVerdict === null) {
    unset.lastVerdict = ''
    unset.lastVerdictOrigin = ''
  }
  if (state.stageDeadlineAt === null) unset.stageDeadlineAt = ''
  if (state.reason === null) unset.reason = ''
  if (state.endedAt === null) unset.endedAt = ''
  if (state.expireAt === null) unset.expireAt = ''
  if (state.pendingEffectKey === null) unset.pendingEffectKey = ''
  if (state.notBefore === null) unset.notBefore = ''
  if (state.endedAt !== null) unset.openSlot = ''
  if (!state.failure) unset.failure = ''
  if (!extra.failureExcerpt) unset.failureExcerpt = ''
  if (state.guidance === null) unset.guidance = ''
  if (state.status !== 'paused' || state.reason !== CONFIRMATION_REASON)
    unset.confirmationDeadlineNotices = ''

  return { $set: set, $unset: unset, $inc: { version: 1 } }
}

export async function applyTransition(
  run: WorkflowRun,
  state: RunState,
  now: Date,
  extra: TransitionExtra = {},
): Promise<WorkflowRun | null> {
  // A transition can discard evidence or replace the Bot assigned to the step.
  if (extra.receipts || (run.failure?.summaryWithheld && !state.failure?.summaryWithheld))
    await preserveStepReads(run)

  return workflowRuns().findOneAndUpdate(
    { _id: run._id, teamId: run.teamId, version: run.version, status: run.status },
    transitionUpdate(state, now, extra),
    { returnDocument: 'after' },
  )
}

export async function saveTransition(
  run: WorkflowRun,
  state: RunState,
  now: Date,
  extra: TransitionExtra = {},
): Promise<WorkflowRun> {
  const updated = await applyTransition(run, state, now, extra)

  if (!updated) throw new AppError(409, 'conflict', 'The run changed; try again')

  return updated
}
