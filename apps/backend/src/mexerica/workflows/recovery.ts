// Workflows (MEP-1791): saves how a person chose to go on after a failed step, and what the apps
// read about that failure.
import { agentConversations } from '@/lib/agent/db'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { AppError } from '@/lib/errors'

import { saveFailureExcerpt } from './failure-excerpt'
import { getWorkflowRun } from './management'
import { RECOVER_CHOICES } from './policy'
import { recordReceipt, stageOrigin } from './receipts'
import { recoverRun } from './recover'
import { onlyOwnerReads } from './repair/audience'
import { isRepairPrivate } from './repair/view'
import { assertRepeat, recoveryFailure, repeatRequired } from './repetition'
import { workflowStagePrompt } from './run-prompt'
import { ownInProject, stepRoom } from './step-bot'
import { movedBy, saveTransition } from './transition-write'

import type { RecoverChoice, StageFailure } from './policy'
import type { RepeatMode } from './repeat-client'
import type { WorkflowRun } from './store'

export type RecoverAnswer = {
  choice: RecoverChoice
  /** The version of the run the person was looking at. */
  version: number
  guidance?: string
  /** The person's own conversation that takes the step over; only with `handoff`. */
  sessionId?: string
  checked?: true
}

type HandoffAnswer = Pick<RecoverAnswer, 'version' | 'guidance'> & { sessionId: string }

/**
 * The guidance reaches the Bot as an instruction, and the Bot acts as the conversation's owner: only
 * who may write in that conversation gives one.
 */
export async function mayGuide(run: WorkflowRun, userId: string): Promise<boolean> {
  const { sessionId } = stepRoom(run)
  const conversation = await agentConversations().findOne({ sessionId, teamId: run.teamId })

  return conversation !== null && canReplyIn(conversation, userId)
}

/**
 * The Bot that takes a step over acts for the person who owns it, so nobody hands work to a Bot of
 * someone else: it is the chooser's own conversation in this project, as for a new workflow.
 */
async function assertMayHandOver(run: WorkflowRun, userId: string, sessionId = ''): Promise<void> {
  const room = { teamId: run.teamId, userId, sessionId }
  const conversation = await ownInProject(run.projectId, room)

  if (!conversation || sessionId === stepRoom(run).sessionId)
    throw new AppError(400, 'invalid_session', 'Choose another conversation of yours here')
  if (!(await canReplyIn(conversation, userId)))
    throw new AppError(403, 'conversation_read_only', 'You cannot write to this Bot')
  if (run.repair && !(await onlyOwnerReads(room)))
    throw new AppError(
      409,
      'repair_conversation_shared',
      'A repair needs a conversation only its owner reads',
    )
}

async function prepareRecovery(
  run: WorkflowRun,
  userId: string,
  answer: RecoverAnswer,
  now: Date,
  mode: RepeatMode,
  preview = false,
) {
  if (isRepairPrivate(run, userId))
    throw new AppError(
      403,
      'repair_needs_owner',
      'Only the owner of the automation can decide this',
    )
  if (run.version !== answer.version)
    throw new AppError(409, 'conflict', 'The run changed; try again')
  const repeating = mode === 'confirm' && (answer.choice === 'retry' || answer.choice === 'handoff')
  const failure = repeating ? await recoveryFailure(run) : run.failure

  const guidance = answer.guidance?.trim()

  if (answer.choice === 'handoff') await assertMayHandOver(run, userId, answer.sessionId)
  else if (guidance && !(await mayGuide(run, userId)))
    throw new AppError(
      403,
      'conversation_read_only',
      'Only someone who can write to this Bot can guide it',
    )
  if (repeating && !preview) assertRepeat(run, failure, answer.checked)
  const result = recoverRun(
    failure && !run.failure ? { ...run, failure } : run,
    run.definitionSnapshot,
    {
      choice: answer.choice,
      by: userId,
      ...(guidance ? { guidance } : {}),
      ...(answer.sessionId ? { sessionId: answer.sessionId } : {}),
    },
    now,
  )

  if (!result.ok) throw new AppError(409, result.error, `Illegal transition: ${result.error}`)

  return result.state
}

/** Read only the material a handoff of this version to this conversation can send. */
export async function previewHandoff(
  run: WorkflowRun,
  userId: string,
  answer: HandoffAnswer,
  now: Date,
  mode: RepeatMode = 'confirm',
) {
  const state = await prepareRecovery(
    run,
    userId,
    { choice: 'handoff', ...answer },
    now,
    mode,
    true,
  )
  const stage = run.definitionSnapshot.stages[state.stageIndex]

  if (stage?.kind !== 'agent_step') throw new AppError(409, 'illegal_transition', 'Not a Bot step')
  const { input, previousOutput, guidance } = workflowStagePrompt(
    { ...run, ...state },
    stage,
    state.idempotencyKey,
  )

  return { input, previousOutput, guidance }
}

/** One conditional write claims the choice, so a second one, or a repeated request, changes nothing. */
export async function recover(
  teamId: string,
  runId: string,
  userId: string,
  answer: RecoverAnswer,
  now = new Date(),
  mode: RepeatMode = 'confirm',
): Promise<WorkflowRun> {
  const run = await getWorkflowRun(teamId, runId)
  const state = await prepareRecovery(run, userId, answer, now, mode)
  const said = answer.choice === 'confirm' ? run.failure?.said : undefined
  const receipts =
    answer.choice === 'confirm' && run.failure
      ? recordReceipt(run, run.failure.summaryWithheld ? null : said, run.failure.at, 'confirmed')
      : undefined

  return saveTransition(run, state, now, {
    ...movedBy(run, userId),
    failureExcerpt:
      mode === 'confirm' && (answer.choice === 'retry' || answer.choice === 'handoff')
        ? await saveFailureExcerpt(run, state)
        : undefined,
    receipts,
    ...(said && run.failure
      ? {
          lastOutput: said,
          lastOutputStage: run.failure.stageKey,
          lastOutputOrigin: stageOrigin(run),
        }
      : {}),
  })
}

export type RunViewer = {
  userId: string
  canDecide: boolean
  canGuide?: boolean
  recoveryFailure?: StageFailure
  repeatMode?: RepeatMode
}

/** What a viewer reads of a failed step, and which answers are theirs to give. */
export function failureView(run: WorkflowRun, viewer: RunViewer) {
  const failure = viewer.recoveryFailure ?? run.failure

  if (!failure) return null
  const hidden = isRepairPrivate(run, viewer.userId)
  const { stageKey, cause, said, at } = failure

  return {
    stageKey,
    cause,
    said: hidden ? null : (said ?? null),
    at: at.toISOString(),
    version: run.version,
    ...(viewer.canDecide && !hidden ? { canPreviewHandoff: true } : {}),
    ...(viewer.repeatMode !== 'legacy-desktop' &&
    viewer.canDecide &&
    !hidden &&
    repeatRequired(run, failure)
      ? { repeatRequired: true as const }
      : {}),
    choices: [
      ...(viewer.canDecide && !hidden
        ? run.failure
          ? RECOVER_CHOICES
          : (['retry', 'handoff'] as const)
        : []),
      ...(viewer.canDecide ? (['cancel'] as const) : []),
    ],
    canGuide: viewer.canDecide && !hidden && viewer.canGuide === true,
  }
}
