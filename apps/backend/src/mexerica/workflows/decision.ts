import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { cancelRun } from './cancel'
import { applyDecision } from './machine'
import { getWorkflowRun } from './management'
import { receiptsBefore } from './receipts'
import { MAX_GUIDANCE } from './recover'
import { mayGuide } from './recovery'
import { decideRepair } from './repair/flow'
import { reviewReturnTarget } from './review-return'
import { mayRunIn, stepRoom } from './step-bot'
import { movedBy, saveTransition } from './transition-write'

import type { Decision } from './policy'
import type { RepairDecision } from './repair/types'
import type { WorkflowRun } from './store'

type DecisionContext = { version?: number; agentCaller?: true; guidance?: string }

async function checkReturn(run: WorkflowRun, userId: string, answer: DecisionContext) {
  const { stages } = run.definitionSnapshot
  const guidance = answer.guidance?.trim()

  if (!guidance || guidance.length > MAX_GUIDANCE)
    throw new AppError(400, 'invalid_guidance', 'Write how the review should change')
  if (
    !config.mexericaWorkflowReviewReturn ||
    answer.agentCaller ||
    run.status !== 'waiting_approval' ||
    !reviewReturnTarget(stages, run.stageIndex)
  )
    throw new AppError(409, 'illegal_transition', 'This review cannot be sent back')

  const review = { ...run, stageIndex: 0 }

  if (!(await mayRunIn(run.projectId, stepRoom(review))))
    throw new AppError(409, 'workflow_creator_without_access', 'The reviewing Agent lost access')
  if (!(await mayGuide(review, userId)))
    throw new AppError(
      403,
      'conversation_read_only',
      'Only someone who can write to this Agent can guide it',
    )

  return guidance
}

export async function decide(
  teamId: string,
  runId: string,
  userId: string,
  decision: Decision | RepairDecision,
  canDecide: boolean,
  now = new Date(),
  answer: DecisionContext = {},
): Promise<WorkflowRun> {
  const run = await getWorkflowRun(teamId, runId)

  if (!canDecide) throw new AppError(403, 'forbidden', 'You cannot decide this workflow run')
  if (decision === 'cancel') return cancelRun(teamId, runId, now, userId)
  if (
    decision !== 'return' &&
    run.definitionSnapshot.stages[run.stageIndex]?.kind === 'repair_action'
  )
    return decideRepair(run, { ...answer, userId, decision }, now)
  if (decision === 'undo' || decision === 'keep')
    throw new AppError(409, 'illegal_transition', 'Illegal transition')
  if (
    (answer.version !== undefined || run.returnedForReview || decision === 'return') &&
    run.version !== answer.version
  )
    throw new AppError(409, 'conflict', 'The run changed; try again')
  if (decision === 'approve' && run.personQuestionId)
    throw new AppError(409, 'workflow_question_pending', 'Review the answer before continuing')
  const guidance = decision === 'return' ? await checkReturn(run, userId, answer) : undefined
  const result = applyDecision(run, run.definitionSnapshot, decision, now, userId, guidance)

  if (!result.ok) throw new AppError(409, result.error, `Illegal transition: ${result.error}`)
  const { state } = result

  return saveTransition(run, state, now, {
    ...movedBy(run, userId),
    ...(state.stageIndex < run.stageIndex
      ? { receipts: receiptsBefore(run, state.stageIndex), lastVerdict: null }
      : {}),
    ...(decision === 'return' ? { returnedForReview: true } : {}),
  })
}
