// Workflows (MEP-1389): the pure state machine. Every transition returns the next run fields or
// an error code; the service and the sweep persist them under a conditional version write.
import {
  addEffect,
  advanceFrom,
  enterStage,
  fail,
  ok,
  push,
  runIdOf,
  stateFrom,
  statusForStage,
  terminal,
} from './machine-shared'
import { GATE_POLL_MS } from './policy'
import { BOT_MISSING, pauseFailed } from './recover'

import type { MachineRun, TransitionResult, WorkflowRules } from './machine-shared'
import type { RunHistoryEntry, StageOutcome } from './policy'

export { applyDecision, enterApproval, pauseRun, resumeRun } from './transitions'
export type { MachineRun, RunState, TransitionResult, WorkflowRules } from './machine-shared'

/** Applies a stage runner result to a running run. */
export function applyStageOutcome(
  run: MachineRun,
  rules: WorkflowRules,
  outcome: StageOutcome,
  now: Date,
  reason?: string,
): TransitionResult {
  if (run.status !== 'running') return fail('illegal_transition')
  const stage = rules.stages[run.stageIndex]

  if (!stage) return fail('unknown_stage')
  const from = run.status
  const entry: Partial<RunHistoryEntry> = { stageKey: stage.key, outcome }
  const failedHistory = push(run, { at: now, from, to: 'failed', ...entry })

  if (rules.maxTokensPerRun !== undefined && run.tokens > rules.maxTokensPerRun) {
    return terminal(
      run,
      'failed',
      'token_cap',
      now,
      addEffect(run.completedEffects, run.idempotencyKey),
      failedHistory,
    )
  }
  if (outcome === 'wait') {
    return ok(
      stateFrom(run, push(run, { at: now, from, to: from, ...entry }), {
        notBefore: new Date(now.getTime() + GATE_POLL_MS),
      }),
    )
  }
  if (outcome === 'block') {
    if (stage.kind === 'agent_step' && run.pendingEffectKey && reason === undefined)
      return ok(pauseFailed(run, stage, 'reported', now, entry))

    return ok(
      stateFrom(run, push(run, { at: now, from, to: 'paused', ...entry }), {
        status: 'paused',
        reason: reason ?? 'blocked',
      }),
    )
  }
  const effects = addEffect(run.completedEffects, run.idempotencyKey)

  if (outcome === 'advance')
    return advanceFrom(
      runIdOf(run),
      run,
      rules,
      { history: run.history, from, entry },
      effects,
      now,
    )
  if (outcome === 'retry') {
    const attempt = run.attempt + 1

    const mayHaveStarted = run.pendingEffectKey !== undefined

    if (stage.kind === 'agent_step' && (mayHaveStarted || attempt >= rules.maxAttemptsPerStage))
      return ok(
        pauseFailed(
          run,
          stage,
          reason === 'timeout'
            ? 'no_answer'
            : attempt >= rules.maxAttemptsPerStage
              ? 'attempts_exhausted'
              : 'reported',
          now,
          entry,
        ),
      )
    if (attempt >= rules.maxAttemptsPerStage)
      return terminal(run, 'failed', 'attempts_exhausted', now, effects, failedHistory)
    const status = statusForStage(stage, from)

    return ok(
      enterStage(
        runIdOf(run),
        stage,
        run.stageIndex,
        attempt,
        effects,
        push(run, { at: now, from, to: status, ...entry }),
        now,
        from,
        run.round,
      ),
    )
  }

  if (stage.kind === 'agent_step')
    return ok(
      pauseFailed(run, stage, reason === BOT_MISSING ? 'bot_missing' : 'reported', now, entry),
    )

  return terminal(run, 'failed', reason ?? 'failed', now, effects, failedHistory)
}
