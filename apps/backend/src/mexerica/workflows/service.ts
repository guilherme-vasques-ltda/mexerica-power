// Workflows (MEP-1389): definitions, runs, human decisions and runner result reports. Every write
// is conditional on the run's version so concurrent replicas cannot apply a transition twice.
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { canSeeProject } from '@/mexerica/projects/access'

import {
  applyDecision,
  applyStageOutcome,
  pauseRun as pauseTransition,
  resumeRun as resumeTransition,
} from './machine'
import { MAX_INPUT, MAX_OUTPUT, validateWorkflowInput } from './policy'
import { workflowRuns, workflows } from './store'

import type { RunState } from './machine'
import type { Decision, StageOutcome, WorkflowDefinition } from './policy'
import type { WorkflowRun, WorkflowSnapshot, WorkflowTrigger } from './store'
import type { NuphosTeamRole } from '@/lib/identity/types'
import type { ProjectDoc } from '@/mexerica/projects/schema'
import type { UpdateFilter } from 'mongodb'

export function canDecideOnRun(
  project: Pick<ProjectDoc, 'visibility' | 'createdBy' | 'memberIds'>,
  userId: string,
  role: NuphosTeamRole,
): boolean {
  return canSeeProject(project, userId) && role !== 'VIEWER'
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export async function createWorkflow(
  teamId: string,
  projectId: string,
  createdBy: string,
  input: unknown,
  now = new Date(),
): Promise<WorkflowDefinition> {
  const candidate = isRecord(input) ? { ...input, createdBy } : input
  const parsed = validateWorkflowInput(candidate)

  if (!parsed.ok) throw new AppError(400, parsed.error, `Invalid workflow: ${parsed.error}`)
  const definition: WorkflowDefinition = {
    _id: new ObjectId(),
    teamId,
    projectId,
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
  const first = definition.stages[0]

  if (!first) throw new AppError(500, 'workflow_invalid', 'The workflow has no stages')
  const _id = new ObjectId()
  const runId = _id.toHexString()
  const snapshot: WorkflowSnapshot = {
    stages: definition.stages.map((stage) => ({ ...stage })),
    maxAttemptsPerStage: definition.maxAttemptsPerStage,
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
    tokens: 0,
    startedBy: input.startedBy,
    trigger: input.trigger ?? { kind: 'manual' },
    history: [],
    version: 1,
    queuedAt: now,
    createdAt: now,
    updatedAt: now,
  }

  await workflowRuns().insertOne(run)

  return run
}

function transitionUpdate(
  state: RunState,
  now: Date,
  extra: { tokens?: number; lastOutput?: string } = {},
): UpdateFilter<WorkflowRun> {
  const set: Record<string, unknown> = {
    status: state.status,
    stageIndex: state.stageIndex,
    attempt: state.attempt,
    stageStartedAt: state.stageStartedAt,
    idempotencyKey: state.idempotencyKey,
    completedEffects: state.completedEffects,
    history: state.history,
    updatedAt: now,
    ...(state.stageDeadlineAt === null ? {} : { stageDeadlineAt: state.stageDeadlineAt }),
    ...(state.reason === null ? {} : { reason: state.reason }),
    ...(state.endedAt === null ? {} : { endedAt: state.endedAt }),
    ...(state.expireAt === null ? {} : { expireAt: state.expireAt }),
    ...(state.pendingEffectKey === null ? {} : { pendingEffectKey: state.pendingEffectKey }),
    ...(state.notBefore === null ? {} : { notBefore: state.notBefore }),
    ...(extra.tokens === undefined ? {} : { tokens: extra.tokens }),
    ...(extra.lastOutput === undefined ? {} : { lastOutput: extra.lastOutput }),
  }
  const unset: Record<string, ''> = {}

  if (state.stageDeadlineAt === null) unset.stageDeadlineAt = ''
  if (state.reason === null) unset.reason = ''
  if (state.endedAt === null) unset.endedAt = ''
  if (state.expireAt === null) unset.expireAt = ''
  if (state.pendingEffectKey === null) unset.pendingEffectKey = ''
  if (state.notBefore === null) unset.notBefore = ''

  return { $set: set, $unset: unset, $inc: { version: 1 } }
}

async function loadRun(teamId: string, runId: string): Promise<WorkflowRun> {
  const run = ObjectId.isValid(runId)
    ? await workflowRuns().findOne({ _id: new ObjectId(runId), teamId })
    : null

  if (!run) throw new AppError(404, 'not_found', 'Run not found')

  return run
}

export async function applyTransition(
  run: WorkflowRun,
  state: RunState,
  now: Date,
  extra: { tokens?: number; lastOutput?: string } = {},
): Promise<WorkflowRun | null> {
  return workflowRuns().findOneAndUpdate(
    { _id: run._id, teamId: run.teamId, version: run.version, status: run.status },
    transitionUpdate(state, now, extra),
    { returnDocument: 'after' },
  )
}

async function saveTransition(run: WorkflowRun, state: RunState, now: Date): Promise<WorkflowRun> {
  const updated = await applyTransition(run, state, now)

  if (!updated) throw new AppError(409, 'conflict', 'The run changed; try again')

  return updated
}

export async function decide(
  teamId: string,
  runId: string,
  userId: string,
  decision: Decision,
  canDecide: boolean,
  now = new Date(),
): Promise<WorkflowRun> {
  const run = await loadRun(teamId, runId)

  if (!canDecide) throw new AppError(403, 'forbidden', 'You cannot decide this workflow run')
  const result = applyDecision(run, run.definitionSnapshot, decision, now, userId)

  if (!result.ok) throw new AppError(409, result.error, `Illegal transition: ${result.error}`)

  return saveTransition(run, result.state, now)
}

export async function pauseRun(
  teamId: string,
  runId: string,
  now = new Date(),
  by?: string,
): Promise<WorkflowRun> {
  const run = await loadRun(teamId, runId)
  const result = pauseTransition(run, now, by)

  if (!result.ok) throw new AppError(409, result.error, `Illegal transition: ${result.error}`)

  return saveTransition(run, result.state, now)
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

  return saveTransition(run, result.state, now)
}

export async function cancelRun(
  teamId: string,
  runId: string,
  now = new Date(),
  by?: string,
): Promise<WorkflowRun> {
  const run = await loadRun(teamId, runId)
  const result = applyDecision(run, run.definitionSnapshot, 'cancel', now, by)

  if (!result.ok) throw new AppError(409, result.error, `Illegal transition: ${result.error}`)

  return saveTransition(run, result.state, now)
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
): Promise<WorkflowRun | null> {
  if (!ObjectId.isValid(runId)) return null
  const run = await workflowRuns().findOne({ _id: new ObjectId(runId), teamId })

  if (!run) return null
  if (run.status !== 'running' || run.pendingEffectKey !== effectKey) return run
  const nextTokens = run.tokens + (tokens ?? 0)
  const result = applyStageOutcome(
    { ...run, tokens: nextTokens },
    run.definitionSnapshot,
    outcome,
    now,
    reason,
  )

  if (!result.ok) return run
  const lastOutput = output === undefined ? undefined : output.slice(0, MAX_OUTPUT)
  const updated = await workflowRuns().findOneAndUpdate(
    {
      _id: run._id,
      teamId,
      version: run.version,
      status: 'running',
      pendingEffectKey: effectKey,
    },
    transitionUpdate(result.state, now, { tokens: nextTokens, lastOutput }),
    { returnDocument: 'after' },
  )

  if (updated) return updated

  return workflowRuns().findOne({ _id: run._id, teamId })
}
