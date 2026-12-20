// Workflows (MEP-1389): workflow definitions and their runs. Runs keep a snapshot of the stages so
// an edit never changes a run already in flight.
import { db } from '@/lib/db'

import type { RunHistoryEntry, RunStatus, WorkflowDefinition } from './policy'
import type { LoopVerdictRecord } from '@/mexerica/loops/verdict'
import type { ObjectId } from 'mongodb'

export type WorkflowSnapshot = Pick<
  WorkflowDefinition,
  'stages' | 'maxAttemptsPerStage' | 'maxTokensPerRun' | 'sessionId' | 'createdBy'
>

export type WorkflowTrigger = {
  kind: 'manual' | 'trigger' | 'webhook'
  ref?: string
}

export type WorkflowRun = {
  _id: ObjectId
  teamId: string
  projectId: string
  workflowId: ObjectId
  workflowRevision: number
  definitionSnapshot: WorkflowSnapshot
  status: RunStatus
  stageIndex: number
  attempt: number
  stageStartedAt: Date
  stageDeadlineAt?: Date
  idempotencyKey: string
  pendingEffectKey?: string
  notBefore?: Date
  completedEffects: string[]
  input?: string
  lastOutput?: string
  lastVerdict?: LoopVerdictRecord
  tokens: number
  startedBy: string
  trigger: WorkflowTrigger
  history: RunHistoryEntry[]
  version: number
  reason?: string
  queuedAt: Date
  endedAt?: Date
  expireAt?: Date
  createdAt: Date
  updatedAt: Date
}

export const workflows = () => db().collection<WorkflowDefinition>('mexerica_workflows')

export const workflowRuns = () => db().collection<WorkflowRun>('mexerica_workflow_runs')

export async function setupWorkflowIndexes(): Promise<void> {
  await workflows().createIndex({ teamId: 1, projectId: 1 }, { name: 'workflow_team_project' })
  await workflowRuns().createIndex(
    { teamId: 1, projectId: 1, status: 1 },
    { name: 'workflow_run_scope_status' },
  )
  await workflowRuns().createIndex(
    { status: 1, stageDeadlineAt: 1 },
    { name: 'workflow_run_status_deadline' },
  )
  await workflowRuns().createIndex(
    { workflowId: 1, status: 1, queuedAt: 1 },
    { name: 'workflow_run_workflow_status_queue' },
  )
  await workflowRuns().createIndex(
    { expireAt: 1 },
    { name: 'workflow_run_expire', expireAfterSeconds: 0 },
  )
}
