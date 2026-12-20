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
  terminal,
} from './machine-shared'
import { OPEN_RUN_STATUSES } from './policy'

import type { MachineRun, TransitionResult, WorkflowRules } from './machine-shared'
import type { Decision, RunHistoryEntry, RunStatus } from './policy'

const MINUTE = 60_000

/** Applies a human decision (approve, reject or cancel) to a run. */
export function applyDecision(
  run: MachineRun,
  rules: WorkflowRules,
  decision: Decision,
  now: Date,
  by?: string,
): TransitionResult {
  const stage = rules.stages[run.stageIndex]
  const entry: Partial<RunHistoryEntry> = {
    stageKey: stage?.key,
    decision,
    ...(by ? { by } : {}),
  }

  if (decision === 'cancel') {
    if (!OPEN_RUN_STATUSES.includes(run.status)) return fail('illegal_transition')

    return terminal(
      run,
      'cancelled',
      'cancelled',
      now,
      run.completedEffects,
      push(run, { at: now, from: run.status, to: 'cancelled', ...entry }),
    )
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
  if (stage.onReject === undefined) {
    return terminal(
      run,
      'failed',
      'rejected',
      now,
      run.completedEffects,
      push(run, { at: now, from: run.status, to: 'failed', ...entry }),
    )
  }
  const targetIndex = rules.stages.findIndex((candidate) => candidate.key === stage.onReject)
  const target = targetIndex === -1 ? undefined : rules.stages[targetIndex]

  if (!target) return fail('unknown_stage')
  const status: RunStatus = target.kind === 'human_approval' ? 'waiting_approval' : 'running'

  return ok(
    enterStage(
      runIdOf(run),
      target,
      targetIndex,
      0,
      run.completedEffects,
      push(run, { at: now, from: run.status, to: status, ...entry }),
      now,
    ),
  )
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

/** Resumes a paused run on its current stage, giving the stage a fresh timeout. */
export function resumeRun(
  run: MachineRun,
  rules: WorkflowRules,
  now: Date,
  by?: string,
): TransitionResult {
  if (run.status !== 'paused') return fail('illegal_transition')
  const stage = rules.stages[run.stageIndex]

  if (!stage) return fail('unknown_stage')
  const status: RunStatus = stage.kind === 'human_approval' ? 'waiting_approval' : 'running'
  const history = push(run, {
    at: now,
    from: run.status,
    to: status,
    stageKey: stage.key,
    ...(by ? { by } : {}),
  })

  return ok(
    stateFrom(run, history, {
      status,
      stageStartedAt: now,
      stageDeadlineAt: new Date(now.getTime() + stage.timeoutMinutes * MINUTE),
      idempotencyKey: idempotencyKeyFor(runIdOf(run), stage.key, run.attempt),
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
