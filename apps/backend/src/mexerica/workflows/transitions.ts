// Workflows (MEP-1389): pure human decisions, approval entry, pause and resume transitions.
import {
  advanceFrom,
  enterStage,
  fail,
  idempotencyKeyFor,
  ok,
  push,
  runIdOf,
  stateFrom,
  statusForStage,
  terminal,
} from './machine-shared'
import { OPEN_RUN_STATUSES } from './policy'
import { reviewReturnTarget } from './review-return'

import type { MachineRun, TransitionResult, WorkflowRules } from './machine-shared'
import type { CancelledStage, Decision, RecoverChoice, RunHistoryEntry, StageDef } from './policy'

const MINUTE = 60_000

/** True when no Bot was ever woken for the current stage before the wake-up being taken back. */
export const isFirstWakeUp = (run: Pick<MachineRun, 'attempt' | 'round'>): boolean =>
  run.attempt === 0 && !run.round

/** What a cancel meets on an agent step: a pause drops the pending key, not the Bot's turn. */
function cancelledStage(run: MachineRun, stage?: StageDef): CancelledStage | undefined {
  if (stage?.kind !== 'agent_step' || !run.stageDeadlineAt) return undefined
  const paused = run.status === 'paused'

  if (paused && run.reason !== 'paused') return undefined
  const met = {
    effectKey: run.pendingEffectKey ?? run.idempotencyKey,
    until: run.stageDeadlineAt,
  }

  if (paused || run.pendingEffectKey) return met

  return isFirstWakeUp(run) ? { ...met, settled: 'not_started' } : undefined
}

const nextRound = (run: MachineRun) => (run.round ?? 0) + 1

/** Applies a human decision to a run. A guided return can only repeat the single review step. */
export function applyDecision(
  run: MachineRun,
  rules: WorkflowRules,
  decision: Decision,
  now: Date,
  by?: string,
  guidance?: string,
): TransitionResult {
  const stage = rules.stages[run.stageIndex]
  const entry: Partial<RunHistoryEntry> = {
    stageKey: stage?.key,
    decision,
    ...(by ? { by } : {}),
  }

  if (decision === 'cancel') {
    if (!OPEN_RUN_STATUSES.includes(run.status)) return fail('illegal_transition')

    const result = terminal(
      run,
      'cancelled',
      'cancelled',
      now,
      run.completedEffects,
      push(run, { at: now, from: run.status, to: 'cancelled', ...entry }),
    )
    const met = cancelledStage(run, stage)

    return result.ok && met ? ok({ ...result.state, cancelledStage: met }) : result
  }
  if (run.status !== 'waiting_approval' || stage?.kind !== 'human_approval')
    return fail('illegal_transition')
  if (decision === 'approve')
    return advanceFrom(
      runIdOf(run),
      run,
      rules,
      { history: run.history, from: run.status, entry },
      run.completedEffects,
      now,
    )
  if (decision === 'return' && (!guidance || !reviewReturnTarget(rules.stages, run.stageIndex)))
    return fail('illegal_transition')
  if (decision === 'reject' && stage.onReject === undefined) {
    return terminal(
      run,
      'failed',
      'rejected',
      now,
      run.completedEffects,
      push(run, { at: now, from: run.status, to: 'failed', ...entry }),
    )
  }
  const targetKey = decision === 'return' ? stage.onReturn : stage.onReject
  const targetIndex = rules.stages.findIndex((candidate) => candidate.key === targetKey)
  const target = targetIndex === -1 ? undefined : rules.stages[targetIndex]

  if (!target) return fail('unknown_stage')
  const status = statusForStage(target, run.status)
  const used = rules.stages.slice(targetIndex, run.stageIndex).some(
    (row) =>
      // Returning to a confirmation always opens a new attempt, including after a manual skip.
      row.kind === 'confirmation_wait' ||
      run.completedEffects.includes(idempotencyKeyFor(runIdOf(run), row.key, 0, run.round)),
  )

  const behind = new Set(rules.stages.slice(0, targetIndex).map((row) => row.key))

  return ok({
    ...enterStage(
      runIdOf(run),
      target,
      targetIndex,
      0,
      run.completedEffects,
      push(run, { at: now, from: run.status, to: status, ...entry }),
      now,
      run.status,
      used || decision === 'return' ? nextRound(run) : run.round,
    ),
    // The steps from the target on run again, so what was skipped among them no longer is.
    ...(run.setAside ? { setAside: run.setAside.filter((row) => behind.has(row.stageKey)) } : {}),
    ...(decision === 'return' ? { guidance } : {}),
  })
}

/** Pauses an open run; its pending effect key is dropped and the stage reruns on resume. */
export function pauseRun(run: MachineRun, now: Date, by?: string): TransitionResult {
  if (!['queued', 'running', 'waiting_approval'].includes(run.status))
    return fail('illegal_transition')

  return ok(
    stateFrom(run, push(run, { at: now, from: run.status, to: 'paused', ...(by ? { by } : {}) }), {
      status: 'paused',
      reason: 'paused',
    }),
  )
}

/**
 * Resumes a paused run on its current stage: a fresh timeout and a new wake-up, same attempt. After
 * a failed step the attempts start over, or an app that only knows Resume would get a single one.
 */
export function resumeRun(
  run: MachineRun,
  rules: WorkflowRules,
  now: Date,
  by?: string,
  choice?: RecoverChoice,
): TransitionResult {
  if (run.status !== 'paused') return fail('illegal_transition')
  const stage = rules.stages[run.stageIndex]

  if (!stage) return fail('unknown_stage')
  const status = statusForStage(stage, run.status)
  const round = nextRound(run)
  const attempt = run.failure ? 0 : run.attempt
  const history = push(run, {
    at: now,
    from: run.status,
    to: status,
    stageKey: stage.key,
    ...(choice ? { decision: choice } : {}),
    ...(by ? { by } : {}),
  })

  return ok(
    stateFrom(run, history, {
      status,
      attempt,
      stageStartedAt: now,
      stageDeadlineAt: new Date(now.getTime() + stage.timeoutMinutes * MINUTE),
      idempotencyKey: idempotencyKeyFor(runIdOf(run), stage.key, attempt, round),
      round,
      ...(run.failure ? { guidance: null } : {}),
    }),
  )
}

/** Marks a running run as waiting for its human_approval stage without running an effect. */
export function enterApproval(run: MachineRun, rules: WorkflowRules, now: Date): TransitionResult {
  if (run.status !== 'running') return fail('illegal_transition')
  const stage = rules.stages[run.stageIndex]

  if (stage?.kind !== 'human_approval') return fail('illegal_transition')

  return ok(
    stateFrom(
      run,
      push(run, { at: now, from: run.status, to: 'waiting_approval', stageKey: stage.key }),
      { status: 'waiting_approval' },
    ),
  )
}
