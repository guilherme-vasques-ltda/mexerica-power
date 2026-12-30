// Workflows (MEP-1791): an agent step that failed pauses its run, and a person chooses how it goes
// on. Pure transitions; the choice is saved under the version the person saw.
import { addEffect, advanceFrom, fail, ok, push, runIdOf, stateFrom } from './machine-shared'
import { resumeRun } from './transitions'

import type { MachineRun, RunState, TransitionResult, WorkflowRules } from './machine-shared'
import type { RecoverChoice, RunHistoryEntry, SetAside, StageDef, StageFailure } from './policy'

export const STAGE_FAILED = 'stage_failed'
/** Why a step whose Bot conversation is gone fails: nobody was woken for it. */
export const BOT_MISSING = 'conversation_missing'
export const MAX_GUIDANCE = 500
export const MAX_NOTES = 240
export const HANDED_OVER_NOTE =
  'Another Bot had this stage before and did not finish it, so part of it may already be done.'

/** The step keeps its place in the run: nothing after it starts until a person chooses. */
export function pauseFailed(
  run: MachineRun,
  stage: StageDef,
  cause: StageFailure['cause'],
  now: Date,
  entry: Partial<RunHistoryEntry>,
): RunState {
  return stateFrom(run, push(run, { at: now, from: run.status, to: 'paused', ...entry }), {
    status: 'paused',
    reason: STAGE_FAILED,
    completedEffects: addEffect(run.completedEffects, run.idempotencyKey),
    failure: { stageKey: stage.key, cause, at: now },
  })
}

/** Applies a person's choice. Only an agent step that failed can be tried again, handed over, skipped or passed. */
export function recoverRun(
  run: MachineRun,
  rules: WorkflowRules,
  answer: { choice: RecoverChoice; by: string; guidance?: string; sessionId?: string },
  now: Date,
): TransitionResult {
  const { choice, by, guidance, sessionId } = answer
  const stage = rules.stages[run.stageIndex]

  if (run.status !== 'paused') return fail('illegal_transition')
  const confirmationSkip = stage?.kind === 'confirmation_wait' && choice === 'skip'

  if (!confirmationSkip && (!run.failure || stage?.kind !== 'agent_step'))
    return fail('illegal_transition')
  if (choice === 'retry' || choice === 'handoff') {
    const again = resumeRun(run, rules, now, by, choice)

    if (!again.ok) return again
    const state = { ...again.state, guidance: guidance ?? null }

    if (choice === 'retry' && guidance) {
      const item = state.history.at(-1)

      if (item)
        return ok({
          ...state,
          history: [...state.history.slice(0, -1), { ...item, guidedRetry: true }],
        })
    }
    if (choice === 'retry') return ok(state)
    if (!sessionId) return fail('illegal_transition')
    const others = (run.stepBots ?? []).filter((row) => row.stageKey !== stage.key)

    return ok({
      ...state,
      stepBots: [...others, { stageKey: stage.key, sessionId, userId: by, at: now }],
    })
  }
  const next = advanceFrom(
    runIdOf(run),
    run,
    rules,
    {
      history: run.history,
      from: run.status,
      entry: { stageKey: stage.key, decision: choice, by },
    },
    run.completedEffects,
    now,
  )
  const aside: SetAside = { stageKey: stage.key, choice, by, at: now }

  return next.ok ? ok({ ...next.state, setAside: [...(run.setAside ?? []), aside] }) : next
}

const asideOf = (run: Pick<MachineRun, 'setAside'>, key: string): SetAside | undefined =>
  run.setAside?.find((row) => row.stageKey === key)

/** What the Bot of a step must know about the steps just before it that no Bot finished. */
export function setAsideNotes(
  run: Pick<MachineRun, 'setAside' | 'stageIndex'>,
  stages: StageDef[],
): string | undefined {
  const titles: Record<SetAside['choice'], string[]> = { skip: [], confirm: [] }

  for (const stage of stages.slice(0, run.stageIndex).toReversed()) {
    if (stage.kind !== 'agent_step') continue
    const aside = asideOf(run, stage.key)

    if (!aside) break
    titles[aside.choice].unshift(`"${stage.title.trim().slice(0, 40)}"`)
  }
  const notes = [
    ...(titles.skip.length > 0
      ? [`Skipped by a person, so there is no result: ${titles.skip.join(', ')}.`]
      : []),
    ...(titles.confirm.length > 0
      ? [`Checked and marked as done by a person: ${titles.confirm.join(', ')}.`]
      : []),
  ]

  return notes.length > 0 ? notes.join(' ').slice(0, MAX_NOTES) : undefined
}

/** The previous output for the next Bot; what a skipped step wrote is no result. */
export function previousOutputOf(
  run: Pick<MachineRun, 'setAside'> & { lastOutput?: string; lastOutputStage?: string },
): string | undefined {
  const { lastOutput, lastOutputStage } = run

  return lastOutputStage && asideOf(run, lastOutputStage)?.choice === 'skip'
    ? undefined
    : lastOutput
}
