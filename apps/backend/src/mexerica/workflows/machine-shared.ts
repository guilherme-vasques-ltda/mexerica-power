// Workflows (MEP-1389): shared pure machine types and state builders.
import { ENDED_RETENTION_MS, MAX_COMPLETED_EFFECTS, MAX_HISTORY } from './policy'

import type {
  CancelledStage,
  RunHistoryEntry,
  RunStatus,
  SetAside,
  StageDef,
  StageFailure,
  RetryContext,
  StepBot,
  WorkflowDefinition,
} from './policy'

const MINUTE = 60_000

export type WorkflowRules = Pick<
  WorkflowDefinition,
  'stages' | 'maxAttemptsPerStage' | 'maxTokensPerRun'
>

export type MachineRun = {
  _id: string | { toHexString(): string }
  status: RunStatus
  stageIndex: number
  attempt: number
  tokens: number
  completedEffects: string[]
  history: RunHistoryEntry[]
  idempotencyKey: string
  stageStartedAt: Date
  stageDeadlineAt?: Date
  pendingEffectKey?: string
  notBefore?: Date
  reason?: string
  endedAt?: Date
  expireAt?: Date
  /** Times a person sent the run over the same step again; it keeps every wake-up's key unique. */
  round?: number
  /** Set only while the run waits for a person because its agent step failed. */
  failure?: StageFailure
  retryContext?: RetryContext
  setAside?: SetAside[]
  stepBots?: StepBot[]
  /** A person's words for the next tries of the current step. */
  guidance?: string
}

export type RunState = {
  status: RunStatus
  stageIndex: number
  attempt: number
  stageStartedAt: Date
  stageDeadlineAt: Date | null
  idempotencyKey: string
  pendingEffectKey: string | null
  notBefore: Date | null
  completedEffects: string[]
  reason: string | null
  endedAt: Date | null
  expireAt: Date | null
  history: RunHistoryEntry[]
  round?: number
  cancelledStage?: CancelledStage
  failure?: StageFailure
  retryContext?: RetryContext
  setAside?: SetAside[]
  stepBots?: StepBot[]
  /** Null clears it; absent leaves it as it is. */
  guidance?: string | null
}

export type TransitionError = 'illegal_transition' | 'unknown_stage'
export type TransitionResult = { ok: true; state: RunState } | { ok: false; error: TransitionError }

export const fail = (error: TransitionError): TransitionResult => ({ ok: false, error })
export const ok = (state: RunState): TransitionResult => ({ ok: true, state })

export const runIdOf = (run: Pick<MachineRun, '_id'>): string =>
  typeof run._id === 'string' ? run._id : run._id.toHexString()

export const idempotencyKeyFor = (
  runId: string,
  stageKey: string,
  attempt: number,
  round = 0,
): string =>
  [runId, stageKey, String(attempt), ...(round > 0 ? [`r${String(round)}`] : [])].join(':')

export function push(run: MachineRun, entry: RunHistoryEntry): RunHistoryEntry[] {
  return [...run.history, entry].slice(-MAX_HISTORY)
}

export function addEffect(effects: string[], key: string): string[] {
  if (effects.includes(key)) return effects

  return [...effects, key].slice(-MAX_COMPLETED_EFFECTS)
}

export function stateFrom(
  run: MachineRun,
  history: RunHistoryEntry[],
  patch: Partial<RunState>,
): RunState {
  return {
    status: run.status,
    stageIndex: run.stageIndex,
    attempt: run.attempt,
    stageStartedAt: run.stageStartedAt,
    stageDeadlineAt: run.stageDeadlineAt ?? null,
    idempotencyKey: run.idempotencyKey,
    pendingEffectKey: null,
    notBefore: null,
    completedEffects: run.completedEffects,
    reason: null,
    endedAt: null,
    expireAt: null,
    history,
    ...(run.round === undefined ? {} : { round: run.round }),
    ...(run.retryContext ? { retryContext: run.retryContext } : {}),
    ...patch,
  }
}

export function terminal(
  run: MachineRun,
  status: RunStatus,
  reason: string | null,
  now: Date,
  completedEffects: string[],
  history: RunHistoryEntry[],
): TransitionResult {
  return ok(
    stateFrom(run, history, {
      status,
      stageDeadlineAt: null,
      completedEffects,
      reason,
      endedAt: now,
      expireAt: new Date(now.getTime() + ENDED_RETENTION_MS),
    }),
  )
}

export function statusForStage(stage: StageDef, from: RunStatus): RunStatus {
  if (stage.kind === 'human_approval') return 'waiting_approval'
  if (from === 'running') return 'running'

  return 'queued'
}

export function enterStage(
  runId: string,
  stage: StageDef,
  stageIndex: number,
  attempt: number,
  completedEffects: string[],
  history: RunHistoryEntry[],
  now: Date,
  from: RunStatus,
  round?: number,
): RunState {
  return {
    status: statusForStage(stage, from),
    stageIndex,
    attempt,
    stageStartedAt: now,
    stageDeadlineAt: new Date(now.getTime() + stage.timeoutMinutes * MINUTE),
    idempotencyKey: idempotencyKeyFor(runId, stage.key, attempt, round),
    pendingEffectKey: null,
    notBefore: null,
    completedEffects,
    reason: null,
    endedAt: null,
    expireAt: null,
    history,
    ...(round === undefined ? {} : { round }),
  }
}

export function advanceFrom(
  runId: string,
  run: MachineRun,
  rules: WorkflowRules,
  base: { history: RunHistoryEntry[]; from: RunStatus; entry: Partial<RunHistoryEntry> },
  completedEffects: string[],
  now: Date,
): TransitionResult {
  const nextIndex = run.stageIndex + 1
  const next = rules.stages[nextIndex]
  const currentKey = rules.stages[run.stageIndex]?.key

  if (!next) {
    const history = [
      ...base.history,
      { at: now, from: base.from, to: 'completed' as const, stageKey: currentKey, ...base.entry },
    ].slice(-MAX_HISTORY)

    return terminal(run, 'completed', null, now, completedEffects, history)
  }
  const status = statusForStage(next, base.from)
  const history = [
    ...base.history,
    { at: now, from: base.from, to: status, stageKey: currentKey, ...base.entry },
  ].slice(-MAX_HISTORY)

  return ok({
    ...enterStage(runId, next, nextIndex, 0, completedEffects, history, now, base.from, run.round),
    guidance: null,
  })
}
