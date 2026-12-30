// Workflows (MEP-1791): saves how a person chose to go on after a failed step, and what the apps
// read about that failure.
import { agentConversations } from '@/lib/agent/db'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { AppError } from '@/lib/errors'

import { getWorkflowRun } from './management'
import { RECOVER_CHOICES } from './policy'
import { recoverRun } from './recover'
import { assertRepeat, recoveryFailure, repeatCheck } from './repetition'
import { carryFailure, confirmedFailureOutput, mayReadFailure } from './retry-context'
import { onlyOwnerReads } from './repair/audience'
import { isRepairPrivate } from './repair/view'
import { ownInProject, stepRoom } from './step-bot'
import { movedBy, saveTransition } from './transition-write'

import type { RecoverChoice, StageFailure } from './policy'
import type { WorkflowRun } from './store'

export type RecoverAnswer = {
  choice: RecoverChoice
  /** The version of the run the person was looking at. */
  version: number
  guidance?: string
  /** The person's own conversation that takes the step over; only with `handoff`. */
  sessionId?: string
  /** The repeat decision displayed by the server for this exact attempt. */
  repeat?: string
}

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

  if (
    !conversation ||
    conversation.kind === 'channel' ||
    conversation.archivedAt ||
    sessionId === stepRoom(run).sessionId
  )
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

/** One conditional write claims the choice, so a second one, or a repeated request, changes nothing. */
export async function recover(
  teamId: string,
  runId: string,
  userId: string,
  answer: RecoverAnswer,
  now = new Date(),
): Promise<WorkflowRun> {
  const run = await getWorkflowRun(teamId, runId)

  if (isRepairPrivate(run, userId))
    throw new AppError(
      403,
      'repair_needs_owner',
      'Only the owner of the automation can decide this',
    )
  if (run.version !== answer.version)
    throw new AppError(409, 'conflict', 'The run changed; try again')
  const guidance = answer.guidance?.trim()

  if (answer.choice === 'handoff') await assertMayHandOver(run, userId, answer.sessionId)
  else if (guidance && !(await mayGuide(run, userId)))
    throw new AppError(
      403,
      'conversation_read_only',
      'Only someone who can write to this Bot can guide it',
    )
  const failure = await recoveryFailure(run)
  const { choice } = answer
  const repeating = choice === 'retry' || choice === 'handoff'

  if (repeating) assertRepeat(repeatCheck(run, failure, choice), answer.repeat)
  const result = recoverRun(
    failure ? { ...run, failure } : run,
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
  const next = repeating ? await carryFailure(run, result.state) : result.state

  const output = answer.choice === 'confirm' ? await confirmedFailureOutput(run, userId) : {}

  return saveTransition(run, next, now, { ...movedBy(run, userId), ...output })
}

export type RunViewer = {
  userId: string
  canDecide: boolean
  canGuide?: boolean
  canReadFailure?: boolean
  recoveryFailure?: StageFailure
}

export async function recoveryViewer(run: WorkflowRun, viewer: RunViewer): Promise<RunViewer> {
  const failure = await recoveryFailure(run)

  if (!failure || isRepairPrivate(run, viewer.userId)) return viewer
  const [canReadFailure, canGuide] = await Promise.all([
    mayReadFailure(run, viewer.userId),
    viewer.canDecide && mayGuide(run, viewer.userId),
  ])

  return { ...viewer, recoveryFailure: failure, canGuide, canReadFailure }
}

/** What a viewer reads of a failed step, and which answers are theirs to give. */
export function failureView(run: WorkflowRun, viewer: RunViewer) {
  const failure = viewer.recoveryFailure ?? run.failure

  if (!failure) return null
  const hidden = isRepairPrivate(run, viewer.userId)
  const { stageKey, cause, said, at } = failure
  const retry = viewer.canDecide && !hidden ? repeatCheck(run, failure, 'retry') : undefined

  return {
    stageKey,
    cause,
    said: !hidden && viewer.canReadFailure ? (said ?? null) : null,
    ...(retry ? { repeat: { retry, handoff: repeatCheck(run, failure, 'handoff') } } : {}),
    at: at.toISOString(),
    version: run.version,
    choices: [
      ...(viewer.canDecide && !hidden ? RECOVER_CHOICES : []),
      ...(viewer.canDecide ? (['cancel'] as const) : []),
    ],
    canGuide: viewer.canDecide && !hidden && viewer.canGuide === true,
  }
}
