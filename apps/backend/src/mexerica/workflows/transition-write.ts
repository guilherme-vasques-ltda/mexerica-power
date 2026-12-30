// Workflows (MEP-1389): the conditional update shared by every run transition.
import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { sharedTasks } from '@/mexerica/shared-tasks/collection'
import { openStatuses } from '@/mexerica/shared-tasks/rules'

import { workflowRuns } from './store'

import type { ConfirmationReceipt } from './confirmation/model'
import type { RunState } from './machine'
import type { StageReceipt } from './receipts'
import type { RepairState } from './repair/types'
import type { WorkflowRun } from './store'
import type { LoopVerdictRecord } from '@/mexerica/loops/verdict'
import type { ClientSession, UpdateFilter } from 'mongodb'

type TransitionExtra = {
  tokens?: number
  lastOutput?: string
  lastOutputStage?: string
  returnedForReview?: true
  receipts?: StageReceipt[]
  confirmationReceipts?: ConfirmationReceipt[]
  lastVerdict?: LoopVerdictRecord | null
  repair?: RepairState
  askedByOthers?: true
}

/** On a run a person moves on: whether that person is not the workflow's creator. */
export const movedBy = (run: WorkflowRun, userId?: string): { askedByOthers?: true } =>
  userId && userId !== run.definitionSnapshot.createdBy ? { askedByOthers: true } : {}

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
    ...(extra.lastOutput === undefined ? {} : { lastOutput: extra.lastOutput }),
    ...(extra.lastOutputStage === undefined ? {} : { lastOutputStage: extra.lastOutputStage }),
    ...(extra.receipts ? { receipts: extra.receipts } : {}),
    ...(extra.confirmationReceipts ? { confirmationReceipts: extra.confirmationReceipts } : {}),
    ...(extra.lastVerdict ? { lastVerdict: extra.lastVerdict } : {}),
    ...(extra.repair === undefined ? {} : { repair: extra.repair }),
    ...(extra.askedByOthers ? { askedByOthers: true } : {}),
    ...(extra.returnedForReview ? { returnedForReview: true } : {}),
  }
  const unset: Record<string, ''> = {}

  if (extra.lastVerdict === null) unset.lastVerdict = ''
  if (extra.returnedForReview) {
    unset.lastOutput = ''
    unset.lastOutputStage = ''
  }
  if (state.stageDeadlineAt === null) unset.stageDeadlineAt = ''
  if (state.reason === null) unset.reason = ''
  if (state.endedAt === null) unset.endedAt = ''
  if (state.expireAt === null) unset.expireAt = ''
  if (state.pendingEffectKey === null) unset.pendingEffectKey = ''
  if (state.notBefore === null) unset.notBefore = ''
  if (state.endedAt !== null) unset.openSlot = ''
  if (!state.failure) unset.failure = ''
  if (state.guidance === null) unset.guidance = ''

  return { $set: set, $unset: unset, $inc: { version: 1 } }
}

export function clearReviewedAnswer(
  run: WorkflowRun,
  state: RunState,
  update: UpdateFilter<WorkflowRun>,
) {
  return run.reviewedAnswer && (run.stageIndex !== state.stageIndex || state.endedAt)
    ? { ...update, $unset: { ...update.$unset, reviewedAnswer: '' as const } }
    : update
}

export async function applyTransition(
  run: WorkflowRun,
  state: RunState,
  now: Date,
  extra: TransitionExtra = {},
): Promise<WorkflowRun | null> {
  const update = clearReviewedAnswer(run, state, transitionUpdate(state, now, extra))
  const filter = { _id: run._id, teamId: run.teamId, version: run.version, status: run.status }
  const taskId = run.personQuestionId

  if (!taskId || (run.stageIndex === state.stageIndex && !state.endedAt))
    return workflowRuns().findOneAndUpdate(filter, update, { returnDocument: 'after' })

  let updated: WorkflowRun | null = null

  await withTransaction(async (session: ClientSession) => {
    updated = await workflowRuns().findOneAndUpdate(
      filter,
      { ...update, $unset: { ...update.$unset, personQuestionId: '', personQuestionBy: '' } },
      { session, returnDocument: 'after' },
    )
    if (!updated) return
    await sharedTasks().updateOne(
      { _id: taskId, 'question.runId': run._id, status: { $in: [...openStatuses] } },
      {
        $set: { status: 'cancelled', updatedAt: now, closedAt: now },
        $inc: { revision: 1 },
        $push: { history: { type: 'cancel', by: 'system', at: now } },
      },
      { session },
    )
  })

  return updated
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
