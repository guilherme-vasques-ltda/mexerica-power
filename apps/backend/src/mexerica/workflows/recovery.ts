// Workflows (MEP-1791): saves how a person chose to go on after a failed step, and what the apps
// read about that failure.
import { AppError } from '@/lib/errors'

import { getWorkflowRun } from './management'
import { recoverRun } from './recover'
import { isRepairPrivate } from './repair/view'
import { saveTransition } from './transition-write'

import type { RecoverChoice } from './policy'
import type { WorkflowRun } from './store'

export type RecoverAnswer = {
  choice: RecoverChoice
  /** The version of the run the person was looking at. */
  version: number
  guidance?: string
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
  const result = recoverRun(
    run,
    run.definitionSnapshot,
    { choice: answer.choice, by: userId, ...(guidance ? { guidance } : {}) },
    now,
  )

  if (!result.ok) throw new AppError(409, result.error, `Illegal transition: ${result.error}`)
  const said = answer.choice === 'confirm' ? run.failure?.said : undefined

  return saveTransition(run, result.state, now, {
    ...(said && run.failure ? { lastOutput: said, lastOutputStage: run.failure.stageKey } : {}),
  })
}

/** What a viewer reads of a failed step, and which answers are theirs to give. */
export function failureView(run: WorkflowRun, viewer: { userId: string; canDecide: boolean }) {
  if (!run.failure) return null
  const hidden = isRepairPrivate(run, viewer.userId)
  const { stageKey, cause, said, at } = run.failure

  return {
    stageKey,
    cause,
    said: hidden ? null : (said ?? null),
    at: at.toISOString(),
    version: run.version,
    choices: [
      ...(viewer.canDecide && !hidden ? (['retry', 'skip', 'confirm'] as const) : []),
      ...(viewer.canDecide ? (['cancel'] as const) : []),
    ],
  }
}
