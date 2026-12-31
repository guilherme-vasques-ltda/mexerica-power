// Workflows (MEP-1389): definitions, runs, human decisions and runner result reports. Every write
// is conditional on the run's version so concurrent replicas cannot apply a transition twice.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { askMark } from '@/mexerica/chrome-extension/asker'

import { cancelRun, recordLateResult } from './cancel'
import { confirmationReference } from './confirmation/model'
import { checkConfirmationSources, workflowHasConfirmation } from './confirmation/source'
import {
  applyDecision,
  applyStageOutcome,
  pauseRun as pauseTransition,
  resumeRun as resumeTransition,
} from './machine'
import { getWorkflow, getWorkflowRun } from './management'
import { MAX_INPUT, MAX_OUTPUT } from './policy'
import { receiptsBefore, recordStep, stageOrigin } from './receipts'
import { decideRepair } from './repair/flow'
import { repairHolds } from './repair/machine'
import { repairForRun } from './repair/start'
import { assertRepeat, recoveryFailure } from './repetition'
import { mayRunIn, stepRoom } from './step-bot'
import { insertOpenRun, workflowRuns } from './store'
import { movedBy, saveTransition, transitionUpdate } from './transition-write'
import { withdrawStageReminder } from './withdraw'

import type { Decision, StageOutcome } from './policy'
import type { RepeatMode } from './repeat-client'
import type { RepairDecision } from './repair/types'
import type { WorkflowRun, WorkflowSnapshot } from './store'
import type { LoopVerdictRecord } from '@/mexerica/loops/verdict'

export { cancelRun } from './cancel'

export { createWorkflow } from './create-workflow'

export type StartRunInput = {
  teamId: string
  projectId: string
  workflowId: string
  startedBy: string
  expectedRevision?: number
  input?: string
  confirmationRequest?: string
  /** The stopped automation a repair workflow is started for. */
  automationId?: string
  automationRevision?: number
  /** A Bot starts it in a turn its owner did not ask for. */
  askedByOthers?: true
}

export async function startRun(input: StartRunInput, now = new Date()): Promise<WorkflowRun> {
  const definition = await getWorkflow(input.teamId, input.projectId, input.workflowId)

  // A legacy start has no reviewed version. It is safe only before the first step edit.
  if (
    (definition.reviewedDraft ||
      input.expectedRevision !== undefined ||
      input.automationRevision !== undefined) &&
    input.expectedRevision !== definition.revision
  )
    throw new AppError(
      409,
      'conflict',
      'The workflow changed. Review its current steps before starting.',
    )
  if (!definition.enabled) throw new AppError(409, 'workflow_disabled', 'The workflow is disabled')
  const { teamId, projectId, sessionId, createdBy } = definition

  if (!(await mayRunIn(projectId, { teamId, sessionId, userId: createdBy })))
    throw new AppError(
      409,
      'workflow_creator_without_access',
      'Whoever created this workflow lost access to the project, or its Bot conversation left it',
    )
  const confirmation = workflowHasConfirmation(definition)

  if (confirmation && !config.mexericaWorkflowConfirmations)
    throw new AppError(409, 'confirmations_off', 'Workflow confirmations are switched off')
  const request = confirmationReference.safeParse(input.confirmationRequest ?? input.input?.trim())

  if (confirmation && !request.success)
    throw new AppError(400, 'invalid_confirmation_request', 'Provide an exact request reference')
  if (confirmation) await checkConfirmationSources(definition.stages, teamId, createdBy, now)
  const first = definition.stages[0]

  if (!first) throw new AppError(500, 'workflow_invalid', 'The workflow has no stages')
  const repair = await repairForRun(
    definition,
    input.startedBy,
    input.automationId,
    now,
    input.automationRevision,
  )
  const _id = new ObjectId()
  const runId = _id.toHexString()
  const snapshot: WorkflowSnapshot = {
    stages: definition.stages.map((stage) => ({ ...stage })),
    maxAttemptsPerStage: definition.maxAttemptsPerStage,
    sessionId: definition.sessionId,
    createdBy: definition.createdBy,
    ...(definition.maxTokensPerRun === undefined
      ? {}
      : { maxTokensPerRun: definition.maxTokensPerRun }),
  }
  const run: WorkflowRun = {
    _id,
    teamId: input.teamId,
    projectId: input.projectId,
    workflowId: definition._id,
    workflowRevision: definition.revision,
    definitionSnapshot: snapshot,
    status: 'queued',
    stageIndex: 0,
    attempt: 0,
    stageStartedAt: now,
    stageDeadlineAt: new Date(now.getTime() + first.timeoutMinutes * 60_000),
    idempotencyKey: `${runId}:${first.key}:0`,
    completedEffects: [],
    ...(confirmation && request.success ? { confirmationRequest: request.data } : {}),
    ...(input.input === undefined ? {} : { input: input.input.slice(0, MAX_INPUT) }),
    ...repair,
    tokens: 0,
    startedBy: input.startedBy,
    ...(input.askedByOthers ? { askedByOthers: true } : {}),
    history: [],
    version: 1,
    queuedAt: now,
    createdAt: now,
    updatedAt: now,
  }

  return insertOpenRun(run)
}

export async function decide(
  teamId: string,
  runId: string,
  userId: string,
  decision: Decision | RepairDecision,
  canDecide: boolean,
  now = new Date(),
  repair: { version?: number; agentCaller?: true } = {},
): Promise<WorkflowRun> {
  const run = await getWorkflowRun(teamId, runId)

  if (!canDecide) throw new AppError(403, 'forbidden', 'You cannot decide this workflow run')
  if (decision === 'cancel') return cancelRun(teamId, runId, now, userId)
  if (run.definitionSnapshot.stages[run.stageIndex]?.kind === 'repair_action')
    return decideRepair(run, { ...repair, userId, decision }, now)
  if (decision === 'undo' || decision === 'keep')
    throw new AppError(409, 'illegal_transition', 'Illegal transition')
  const result = applyDecision(run, run.definitionSnapshot, decision, now, userId)

  if (!result.ok) throw new AppError(409, result.error, `Illegal transition: ${result.error}`)

  const { state } = result
  const sentBack = state.stageIndex < run.stageIndex

  return saveTransition(run, state, now, {
    ...movedBy(run, userId),
    ...(sentBack ? { receipts: receiptsBefore(run, state.stageIndex), lastVerdict: null } : {}),
  })
}

export async function pauseRun(
  teamId: string,
  runId: string,
  now = new Date(),
  by?: string,
): Promise<WorkflowRun> {
  const run = await getWorkflowRun(teamId, runId)

  if (repairHolds(run, 'pause'))
    throw new AppError(409, 'repair_busy', 'The repair is in progress and cannot be paused')
  const result = pauseTransition(run, now, by)

  if (!result.ok) throw new AppError(409, result.error, `Illegal transition: ${result.error}`)
  const paused = await saveTransition(run, result.state, now)

  if (run.pendingEffectKey) await withdrawStageReminder(run, run.pendingEffectKey)

  return paused
}

export async function resumeRun(
  teamId: string,
  runId: string,
  now = new Date(),
  by?: string,
  mode: RepeatMode = 'confirm',
): Promise<WorkflowRun> {
  const run = await getWorkflowRun(teamId, runId)

  if (mode === 'confirm' && run.status === 'paused') assertRepeat(run, await recoveryFailure(run))
  const result = resumeTransition(run, run.definitionSnapshot, now, by)

  if (!result.ok) throw new AppError(409, result.error, `Illegal transition: ${result.error}`)

  return saveTransition(run, result.state, now, movedBy(run, by))
}

/** Callers must have verified the run belongs to the caller's team; teamId scopes reads and writes. */
export async function reportAgentResult(
  teamId: string,
  runId: string,
  effectKey: string,
  outcome: StageOutcome,
  // null means the summary was withheld. An omitted or empty summary is different.
  output: string | null | undefined,
  tokens: number | undefined,
  reason?: string,
  now = new Date(),
  lastVerdict?: LoopVerdictRecord,
): Promise<WorkflowRun | null> {
  if (!ObjectId.isValid(runId)) return null
  const run = await workflowRuns().findOne({ _id: new ObjectId(runId), teamId })

  if (!run) return null
  const summary = output === null ? null : output?.slice(0, MAX_OUTPUT)
  const text = summary === null ? '' : summary
  const report = {
    outcome,
    output: summary,
    tokens,
    lastVerdict: output === null ? null : lastVerdict,
  }

  if (run.status === 'cancelled' && run.cancelledStage?.effectKey === effectKey)
    return recordLateResult(run, effectKey, report, now)
  if (run.status !== 'running' || run.pendingEffectKey !== effectKey) return run
  // Only the repair itself moves a repair stage: a report can neither skip its approval nor its proof.
  const currentStage = run.definitionSnapshot.stages[run.stageIndex]?.kind

  if (currentStage === 'repair_action' || currentStage === 'confirmation_wait') return run
  const nextTokens = run.tokens + (tokens ?? 0)
  const result = applyStageOutcome(
    { ...run, tokens: nextTokens },
    run.definitionSnapshot,
    outcome,
    now,
    reason,
  )

  if (!result.ok) return run
  const origin = stageOrigin(run)
  const receipts = recordStep(run, result.state, outcome, summary, now)
  const { failure } = result.state
  // What a failed step said is kept with its failure: the output of the step before it still counts.
  const state = failure
    ? {
        ...result.state,
        failure: {
          ...failure,
          ...(summary === null ? { summaryWithheld: true as const } : {}),
          ...(text?.trim() ? { said: text } : {}),
        },
      }
    : result.state
  const written =
    failure || text === undefined
      ? {}
      : {
          lastOutput: text,
          lastOutputStage: run.definitionSnapshot.stages[run.stageIndex]?.key,
          lastOutputOrigin: origin,
        }
  // The next steps may read what it said, and someone else may have written in that turn.
  const mark = text === undefined ? {} : await askMark(stepRoom(run))
  const updated = await workflowRuns().findOneAndUpdate(
    {
      _id: run._id,
      teamId,
      version: run.version,
      status: 'running',
      pendingEffectKey: effectKey,
    },
    transitionUpdate(state, now, {
      tokens: nextTokens,
      ...written,
      ...mark,
      receipts,
      lastVerdict: report.lastVerdict,
      lastVerdictOrigin: report.lastVerdict ? origin : undefined,
    }),
    { returnDocument: 'after' },
  )

  if (updated) return updated
  const current = await workflowRuns().findOne({ _id: run._id, teamId })

  // The cancel won the race for this version: the result is late now, not lost.
  if (current?.status === 'cancelled' && current.cancelledStage?.effectKey === effectKey)
    return recordLateResult(current, effectKey, report, now)

  return current
}
