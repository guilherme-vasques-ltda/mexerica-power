import { AppError } from '@/lib/errors'

import { validateWorkflowInput } from './definition-input'
import { getWorkflow } from './management'
import { ownInProject } from './step-bot'
import { workflows } from './store'

import type { StageDef } from './policy'

export const libraryStages = (stages: StageDef[]) =>
  stages.every(
    (stage) => stage.kind === 'agent_step' || (stage.kind === 'human_approval' && !stage.onReject),
  )

type Edit = { revision: number; name: string; stages: unknown[] }

export async function saveWorkflowDraft(
  teamId: string,
  projectId: string,
  workflowId: string,
  userId: string,
  edit: Edit,
  now: Date,
) {
  const previous = await getWorkflow(teamId, projectId, workflowId)

  if (previous.createdBy !== userId)
    throw new AppError(403, 'forbidden', 'Only the creator can edit this workflow')
  const modified = validateWorkflowInput({ ...previous, name: edit.name, stages: edit.stages })

  if (!modified.ok || !libraryStages(modified.value.stages) || !libraryStages(previous.stages))
    throw new AppError(
      400,
      'invalid_workflow_draft',
      'This editor supports agent and approval steps',
    )
  if (!(await ownInProject(projectId, { teamId, userId, sessionId: previous.sessionId })))
    throw new AppError(
      400,
      'invalid_session',
      'The workflow conversation is no longer in the project',
    )

  const updated = await workflows().findOneAndUpdate(
    {
      _id: previous._id,
      teamId,
      projectId,
      createdBy: userId,
      revision: edit.revision,
      salesCorrection: { $exists: false },
    },
    {
      $set: {
        name: modified.value.name,
        stages: modified.value.stages,
        enabled: false,
        reviewedDraft: true,
        updatedAt: now,
      },
      $inc: { revision: 1 },
    },
    { returnDocument: 'after' },
  )

  if (!updated)
    throw new AppError(
      409,
      'conflict',
      'This workflow changed. Reopen it to edit the current version',
    )

  return updated
}
