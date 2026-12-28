// Workflow capacity as seen by the scheduler and, for a queued run, the project viewer.
import { logError } from '@/lib/observability'

import { MAX_RUNNING_PER_TEAM } from './policy'
import { SLOTLESS_PHASES } from './repair/types'
import { workflowRuns } from './store'

import type { WorkflowDefinition } from './policy'
import type { WorkflowRun } from './store'

/** Only running work occupies a slot. Some repairs are waiting for an outside event. */
export const HOLDS_SLOT = {
  status: 'running' as const,
  'repair.steps.phase': { $nin: [...SLOTLESS_PHASES] },
}

export type QueueWait = 'team_capacity' | 'workflow_capacity'
type ProjectRuns = { workflows: WorkflowDefinition[]; runs: WorkflowRun[] }

/** Derive explanations for visible runs from one bounded read of the team's active slots. */
export async function queueWaits(
  teamId: string,
  list: ProjectRuns,
): Promise<Map<string, QueueWait>> {
  const reasons = new Map<string, QueueWait>()
  const queued = list.runs.filter((run) => run.status === 'queued' && run.teamId === teamId)

  if (queued.length === 0) return reasons

  try {
    const occupied = await workflowRuns()
      .find({ teamId, ...HOLDS_SLOT }, { projection: { _id: 0, workflowId: 1 } })
      .limit(MAX_RUNNING_PER_TEAM)
      .toArray()
    const definitions = new Map(list.workflows.map((row) => [row._id.toHexString(), row]))

    for (const run of queued) {
      const definition = definitions.get(run.workflowId.toHexString())

      if (!definition || definition.teamId !== teamId || definition.projectId !== run.projectId)
        continue
      if (occupied.length >= MAX_RUNNING_PER_TEAM) {
        reasons.set(run._id.toHexString(), 'team_capacity')
      } else if (
        occupied.filter((row) => row.workflowId.equals(run.workflowId)).length >=
        definition.maxConcurrentRuns
      ) {
        reasons.set(run._id.toHexString(), 'workflow_capacity')
      }
    }
  } catch (error) {
    logError('mexerica.workflow.queue_capacity_unavailable', error)
  }

  return reasons
}
