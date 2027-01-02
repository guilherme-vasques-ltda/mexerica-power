// Workflows (MEP-1389): reading, listing, enabling and removing workflow definitions and runs.
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { byAgentRequest } from '@/mexerica/own-request/agent-written'
import { canSeeProject } from '@/mexerica/projects/access'

import { OPEN_RUN_STATUSES } from './policy'
import { workflowRuns, workflows } from './store'

import type { WorkflowDefinition } from './policy'
import type { WorkflowRun } from './store'
import type { NuphosTeamRole } from '@/lib/identity/types'
import type { ProjectDoc } from '@/mexerica/projects/schema'

const DAY_MS = 24 * 60 * 60 * 1000
const LIST_WORKFLOWS = 200
const LIST_RUNS = 500

function requireId(id: string): ObjectId {
  if (!ObjectId.isValid(id)) throw new AppError(404, 'not_found', 'Workflow not found')

  return new ObjectId(id)
}

export async function getWorkflow(
  teamId: string,
  projectId: string,
  workflowId: string,
): Promise<WorkflowDefinition> {
  const definition = await workflows().findOne({
    _id: requireId(workflowId),
    teamId,
    projectId,
  })

  if (!definition) throw new AppError(404, 'not_found', 'Workflow not found')

  return definition
}

export async function listProjectWorkflows(
  teamId: string,
  projectId: string,
  now = new Date(),
): Promise<{ workflows: WorkflowDefinition[]; runs: WorkflowRun[] }> {
  const definitions = await workflows()
    .find({ teamId, projectId })
    .sort({ createdAt: -1, _id: -1 })
    .limit(LIST_WORKFLOWS)
    .toArray()

  if (definitions.length === 0) return { workflows: [], runs: [] }
  const since = new Date(now.getTime() - 7 * DAY_MS)
  const runs = await workflowRuns()
    .find({
      teamId,
      projectId,
      workflowId: { $in: definitions.map((definition) => definition._id) },
      $or: [
        { status: { $in: [...OPEN_RUN_STATUSES] } },
        { status: { $in: ['completed', 'failed', 'cancelled'] }, endedAt: { $gte: since } },
      ],
    })
    .sort({ createdAt: -1, _id: -1 })
    .limit(LIST_RUNS)
    .toArray()

  return { workflows: definitions, runs }
}

export async function setWorkflowEnabled(
  teamId: string,
  projectId: string,
  workflowId: string,
  enabled: boolean,
  now = new Date(),
  expectedRevision?: number,
): Promise<WorkflowDefinition> {
  const byAgent = enabled && byAgentRequest()
  const updated = await workflows().findOneAndUpdate(
    {
      _id: requireId(workflowId),
      teamId,
      projectId,
      ...(expectedRevision !== undefined
        ? { revision: expectedRevision }
        : enabled
          ? { reviewedDraft: { $ne: true } }
          : {}),
    },
    {
      $set: { enabled, updatedAt: now, ...(byAgent ? { enabledByAgent: true as const } : {}) },
      ...(enabled && !byAgent ? { $unset: { enabledByAgent: '' as const } } : {}),
      $inc: { revision: 1 },
    },
    { returnDocument: 'after' },
  )

  if (!updated) {
    await getWorkflow(teamId, projectId, workflowId)
    throw new AppError(409, 'conflict', 'Review the latest workflow before activating it')
  }

  return updated
}

export async function deleteWorkflow(
  teamId: string,
  projectId: string,
  workflowId: string,
): Promise<void> {
  const definition = await getWorkflow(teamId, projectId, workflowId)
  const open = await workflowRuns().countDocuments({
    teamId,
    workflowId: definition._id,
    status: { $in: [...OPEN_RUN_STATUSES] },
  })

  if (open > 0) throw new AppError(409, 'workflow_has_open_runs', 'Workflow still has open runs')
  await workflows().deleteOne({ _id: definition._id, teamId, projectId })
}

export async function getWorkflowRun(teamId: string, runId: string): Promise<WorkflowRun> {
  const run = ObjectId.isValid(runId)
    ? await workflowRuns().findOne({ _id: new ObjectId(runId), teamId })
    : null

  if (!run) throw new AppError(404, 'not_found', 'Run not found')

  return run
}

export function canDecideOnRun(
  project: Pick<ProjectDoc, 'visibility' | 'createdBy' | 'memberIds'>,
  userId: string,
  role: NuphosTeamRole,
): boolean {
  return (role === 'ADMINISTRATOR' || role === 'EDITOR') && canSeeProject(project, userId)
}
