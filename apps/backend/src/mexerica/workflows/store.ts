// Workflows (MEP-1389): workflow definitions and their runs. Runs keep a snapshot of the stages so
// an edit never changes a run already in flight.
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import { MAX_OPEN_RUNS_PER_WORKFLOW, OPEN_RUN_STATUSES } from './policy'

import type { ConfirmationDeadlineNotice } from './confirmation/deadline'
import type { ConfirmationReceipt } from './confirmation/model'
import type { FailureExcerpt } from './failure-excerpt'
import type {
  CancelledStage,
  RunHistoryEntry,
  RunStatus,
  SetAside,
  StageFailure,
  StepBot,
  WorkflowDefinition,
} from './policy'
import type { StageOrigin, StageReceipt } from './receipts'
import type { RepairState } from './repair/types'
import type { LoopVerdictRecord } from '@/mexerica/loops/verdict'
import type { ObjectId } from 'mongodb'

export type WorkflowSnapshot = Pick<
  WorkflowDefinition,
  'stages' | 'maxAttemptsPerStage' | 'maxTokensPerRun' | 'sessionId' | 'createdBy'
>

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
  /** Set only on a run cancelled on an agent step. */
  cancelledStage?: CancelledStage
  /** Absent on runs nobody resumed or sent back, and on runs older than this field. */
  round?: number
  /** Set only on a run whose workflow repairs an automation. */
  repair?: RepairState
  notBefore?: Date
  completedEffects: string[]
  openSlot?: number
  input?: string
  confirmationRequest?: string
  /** Where the creator acts for this request; only they read it. */
  confirmationLink?: string
  confirmationReceipts?: ConfirmationReceipt[]
  confirmationDeadlineNotices?: ConfirmationDeadlineNotice[]
  /** Set only while the run waits for a person because its agent step failed. */
  failure?: StageFailure
  failureExcerpt?: FailureExcerpt
  /** The failed steps a person skipped or marked as done. */
  setAside?: SetAside[]
  /** The steps a person handed to another of their Bots. */
  stepBots?: StepBot[]
  /** What a person asked of the Bot when trying the current step again. */
  guidance?: string
  receipts?: StageReceipt[]
  lastOutput?: string
  /** The step `lastOutput` came from; absent on runs older than this field. */
  lastOutputStage?: string
  lastOutputOrigin?: StageOrigin
  lastVerdict?: LoopVerdictRecord
  lastVerdictOrigin?: StageOrigin
  tokens: number
  startedBy: string
  /** Someone other than the workflow's creator moved the run, or may have: its steps are not only theirs. */
  askedByOthers?: true
  /** What started or moved it follows words an Agent wrote with its person's access. */
  agentWritten?: true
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
  await workflowRuns().createIndex({ teamId: 1, status: 1 }, { name: 'workflow_run_team_status' })
  await workflowRuns().createIndex(
    { status: 1, stageDeadlineAt: 1 },
    { name: 'workflow_run_status_deadline' },
  )
  await workflowRuns().createIndex(
    { 'confirmationDeadlineNotices.at': 1 },
    {
      name: 'workflow_run_confirmation_notice_due',
      partialFilterExpression: { 'confirmationDeadlineNotices.at': { $exists: true } },
    },
  )
  await workflowRuns().createIndex(
    { workflowId: 1, status: 1, queuedAt: 1 },
    { name: 'workflow_run_workflow_status_queue' },
  )
  await workflowRuns().createIndex(
    { workflowId: 1, openSlot: 1 },
    {
      name: 'workflow_run_workflow_open_slot',
      partialFilterExpression: { openSlot: { $exists: true } },
      unique: true,
    },
  )
  await workflowRuns().createIndex(
    { expireAt: 1 },
    { name: 'workflow_run_expire', expireAfterSeconds: 0 },
  )
}

/** Reserves a free open slot for a new run; the unique partial index settles races. */
export async function insertOpenRun(run: WorkflowRun): Promise<WorkflowRun> {
  const held = await workflowRuns()
    .find(
      {
        workflowId: run.workflowId,
        status: { $in: [...OPEN_RUN_STATUSES] },
        openSlot: { $exists: true },
      },
      { projection: { openSlot: 1 } },
    )
    .toArray()
  const taken = new Set(held.flatMap((row) => (row.openSlot === undefined ? [] : [row.openSlot])))

  for (let slot = 0; slot < MAX_OPEN_RUNS_PER_WORKFLOW; slot += 1) {
    if (taken.has(slot)) continue
    const candidate: WorkflowRun = { ...run, openSlot: slot }

    try {
      await workflowRuns().insertOne(candidate)

      return candidate
    } catch (error) {
      if (!isDuplicateKey(error)) throw error
    }
  }

  throw new AppError(409, 'too_many_runs', 'This workflow has too many open runs')
}
