// Workflows (MEP-1627): what a run needs before it can repair an automation, checked at its start.
import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { onlyOwnerReads } from './audience'
import { stoppedAutomations } from './automation-resume'

import type { WorkflowDefinition } from '../policy'
import type { WorkflowRun } from '../store'
import type { RepairPreview } from './types'

const when = (date: Date | null) => date?.toISOString() ?? 'unknown'

/** What the Bot reads to find the cause. It is kept because turning the automation on erases it. */
const casePrompt = (found: RepairPreview & { id: string }) =>
  [
    `Automation: ${found.name} (id ${found.id})`,
    `Failed runs in a row: ${String(found.failures)}`,
    `Stopped at: ${when(found.stoppedAt)}`,
    `Last good run: ${when(found.lastGoodRunAt)}`,
    `Why it stopped: ${found.reason ?? 'unknown'}`,
  ].join('\n')

export const repairsAutomation = (definition: Pick<WorkflowDefinition, 'stages'>): boolean =>
  definition.stages.some((stage) => stage.kind === 'repair_action')

/** The repair a new run carries; nothing for a workflow that repairs nothing. */
export async function repairForRun(
  definition: WorkflowDefinition,
  startedBy: string,
  automationId: string | undefined,
  now: Date,
  automationRevision?: number,
): Promise<Pick<WorkflowRun, 'repair' | 'input'>> {
  if (!repairsAutomation(definition)) {
    if (automationRevision !== undefined)
      throw new AppError(409, 'conflict', 'This workflow no longer repairs an automation')

    return {}
  }
  if (!config.mexericaWorkflowRepairs)
    throw new AppError(409, 'repair_off', 'Repairs are switched off on this server')
  // Its Bot reads why the automation stopped, so nobody else's conversation may run it.
  if (definition.createdBy !== startedBy)
    throw new AppError(403, 'repair_needs_owner', 'Only who created this workflow can start it')
  if (automationId === undefined)
    throw new AppError(
      409,
      'automation_required',
      'Its owner starts this workflow in the app, by choosing the stopped automation',
    )
  const [found] = await stoppedAutomations(
    { teamId: definition.teamId, userId: startedBy, projectId: definition.projectId },
    now,
    automationId,
  )

  if (!found)
    throw new AppError(409, 'automation_not_stopped', 'This automation is not stopped anymore')
  if (automationRevision !== undefined && automationRevision !== found.version)
    throw new AppError(409, 'conflict', 'The automation changed. Review it before investigating.')
  if (!(await onlyOwnerReads({ ...definition, userId: startedBy })))
    throw new AppError(
      409,
      'repair_conversation_shared',
      'Other people can read the conversation of this workflow, and its Bot would tell them why the automation stopped',
    )

  return {
    repair: { automationId: found.id, ownerUserId: startedBy, steps: [] },
    input: casePrompt(found),
  }
}
