// Workflows (MEP-1389): definitions, runs, human decisions and runner result reports. Every write
// is conditional on the run's version so concurrent replicas cannot apply a transition twice.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { askMark } from '@/mexerica/chrome-extension/asker'

import { cancelRun, recordLateResult } from './cancel'
import {
  applyDecision,
  applyStageOutcome,
  pauseRun as pauseTransition,
  resumeRun as resumeTransition,
} from './machine'
import { validateWorkflowInput } from './definition-input'
import { MAX_INPUT, MAX_OUTPUT, MAX_SESSION } from './policy'
import { decideRepair } from './repair/flow'
import { repairHolds } from './repair/machine'
import { repairForRun, repairsAutomation } from './repair/start'
import { mayRunIn, ownInProject, stepRoom } from './step-bot'
import { insertOpenRun, workflowRuns, workflows } from './store'
import { movedBy, saveTransition, transitionUpdate } from './transition-write'
import { withdrawStageReminder } from './withdraw'

import type { Decision, StageOutcome, WorkflowDefinition } from './policy'
import type { RepairDecision } from './repair/types'
import type { WorkflowRun, WorkflowSnapshot, WorkflowTrigger } from './store'
import type { LoopVerdictRecord } from '@/mexerica/loops/verdict'

export { cancelRun } from './cancel'
export { canDecideOnRun } from './management'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export async function createWorkflow(
  teamId: string,
  projectId: string,
  createdBy: string,
  input: unknown,
  now = new Date(),
): Promise<WorkflowDefinition> {
  const sessionId =
    isRecord(input) && typeof input.sessionId === 'string' ? input.sessionId.trim() : ''
  const candidate = isRecord(input) ? { ...input, createdBy } : input
  const parsed = validateWorkflowInput(candidate)

  if (!parsed.ok) throw new AppError(400, parsed.error, `Invalid workflow: ${parsed.error}`)
  if (repairsAutomation(parsed.value) && !config.mexericaWorkflowRepairs)
    throw new AppError(409, 'repair_off', 'Repairs are switched off on this server')
  if (!sessionId || sessionId.length > MAX_SESSION)
    throw new AppError(400, 'invalid_session', 'The session must be a conversation of this project')
  if (!(await ownInProject(projectId, { teamId, userId: createdBy, sessionId })))
    throw new AppError(400, 'invalid_session', 'The session must be a conversation of this project')
  const definition: WorkflowDefinition = {
    _id: new ObjectId(),
    teamId,
    projectId,
    sessionId,
    name: parsed.value.name,
    createdBy,
    stages: parsed.value.stages,
    maxConcurrentRuns: parsed.value.maxConcurrentRuns,
    maxAttemptsPerStage: parsed.value.maxAttemptsPerStage,
    ...(parsed.value.maxTokensPerRun === undefined
      ? {}
      : { maxTokensPerRun: parsed.value.maxTokensPerRun }),
    enabled: parsed.value.enabled,
    revision: 1,
    createdAt: now,
    updatedAt: now,
  }

  await workflows().insertOne(definition)

  return definition
}

export type StartRunInput = {
  teamId: string
  projectId: string
  workflowId: string
  startedBy: string
  trigger?: WorkflowTrigger
  input?: string
  /** The stopped automation a repair workflow is started for. */
  automationId?: string
  /** A Bot starts it in a turn its owner did not ask for. */
  askedByOthers?: true
}

export async function startRun(input: StartRunInput, now = new Date()): Promise<WorkflowRun> {
  if (!ObjectId.isValid(input.workflowId))
    throw new AppError(404, 'not_found', 'Workflow not found')
  const definition = await workflows().findOne({
    _id: new ObjectId(input.workflowId),
    teamId: input.teamId,
    projectId: input.projectId,
  })

  if (!definition) throw new AppError(404, 'not_found', 'Workflow not found')
  if (!definition.enabled) throw new AppError(409, 'workflow_disabled', 'The workflow is disabled')
  const { teamId, projectId, sessionId, createdBy } = definition

  if (!(await mayRunIn(projectId, { teamId, sessionId, userId: createdBy })))
    throw new AppError(
      409,
      'workflow_creator_without_access',
      'Whoever created this workflow lost access to the project, or its Bot conversation left it',
    )
  const first = definition.stages[0]

  if (!first) throw new AppError(500, 'workflow_invalid', 'The workflow has no stages')
  const repair = await repairForRun(definition, input.startedBy, input.automationId, now)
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
    ...(input.input === undefined ? {} : { input: input.input.slice(0, MAX_INPUT) }),
    ...repair,
    tokens: 0,
    startedBy: input.startedBy,
    ...(input.askedByOthers ? { askedByOthers: true } : {}),
    trigger: input.trigger ?? { kind: 'manual' },
    history: [],
    version: 1,
    queuedAt: now,
    createdAt: now,
    updatedAt: now,
  }

  return insertOpenRun(run)
}

async function loadRun(teamId: string, runId: string): Promise<WorkflowRun> {
  const run = ObjectId.isValid(runId)
    ? await workflowRuns().findOne({ _id: new ObjectId(runId), teamId })
    : null

  if (!run) throw new AppError(404, 'not_found', 'Run not found')

  return run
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
  const run = await loadRun(teamId, runId)

  if (!canDecide) throw new AppError(403, 'forbidden', 'You cannot decide this workflow run')
  if (decision === 'cancel') return cancelRun(teamId, runId, now, userId)
  if (run.definitionSnapshot.stages[run.stageIndex]?.kind === 'repair_action')
    return decideRepair(run, { ...repair, userId, decision }, now)
  if (decision === 'undo' || decision === 'keep')
    throw new AppError(409, 'illegal_transition', 'Illegal transition')
  const result = applyDecision(run, run.definitionSnapshot, decision, now, userId)

  if (!result.ok) throw new AppError(409, result.error, `Illegal transition: ${result.error}`)

  return saveTransition(run, result.state, now, movedBy(run, userId))
}

export async function pauseRun(
  teamId: string,
  runId: string,
  now = new Date(),
  by?: string,
): Promise<WorkflowRun> {
  const run = await loadRun(teamId, runId)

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
): Promise<WorkflowRun> {
  const run = await loadRun(teamId, runId)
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
  output: string | undefined,
  tokens: number | undefined,
  reason?: string,
  now = new Date(),
  lastVerdict?: LoopVerdictRecord,
): Promise<WorkflowRun | null> {
  if (!ObjectId.isValid(runId)) return null
  const run = await workflowRuns().findOne({ _id: new ObjectId(runId), teamId })

  if (!run) return null
  if (run.status === 'cancelled' && run.cancelledStage?.effectKey === effectKey)
    return recordLateResult(run, effectKey, { outcome, output, tokens, lastVerdict }, now)
  if (run.status !== 'running' || run.pendingEffectKey !== effectKey) return run
  // Only the repair itself moves a repair stage: a report can neither skip its approval nor its proof.
  if (run.definitionSnapshot.stages[run.stageIndex]?.kind === 'repair_action') return run
  const nextTokens = run.tokens + (tokens ?? 0)
  const result = applyStageOutcome(
    { ...run, tokens: nextTokens },
    run.definitionSnapshot,
    outcome,
    now,
    reason,
  )

  if (!result.ok) return run
  const text = output === undefined ? undefined : output.slice(0, MAX_OUTPUT)
  const { failure } = result.state
  // What a failed step said is kept with its failure: the output of the step before it still counts.
  const state =
    failure && text?.trim()
      ? { ...result.state, failure: { ...failure, said: text } }
      : result.state
  const written =
    failure || text === undefined
      ? {}
      : {
          lastOutput: text,
          lastOutputStage: run.definitionSnapshot.stages[run.stageIndex]?.key,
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
    transitionUpdate(state, now, { tokens: nextTokens, ...written, ...mark, lastVerdict }),
    { returnDocument: 'after' },
  )

  if (updated) return updated
  const current = await workflowRuns().findOne({ _id: run._id, teamId })

  // The cancel won the race for this version: the result is late now, not lost.
  if (current?.status === 'cancelled' && current.cancelledStage?.effectKey === effectKey)
    return recordLateResult(current, effectKey, { outcome, output, tokens, lastVerdict }, now)

  return current
}
