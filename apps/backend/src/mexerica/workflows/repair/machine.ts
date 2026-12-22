// Workflows (MEP-1627): the pure transitions of a repair stage. Each returns the run's next fields
// and its repair record; the flow saves both in one conditional write.
import { addEffect, advanceFrom, push, runIdOf, stateFrom, terminal } from '../machine-shared'

import { APPLIED_PHASES, BUSY_PHASES, versionAfter } from './types'

import type { RunState, TransitionResult } from '../machine-shared'
import type { RunHistoryEntry, RunStatus } from '../policy'
import type { WorkflowRun } from '../store'
import type { RepairPreview, RepairState, RepairStep } from './types'

export type RepairMove = { state: RunState; repair: RepairState }
type Entry = Pick<RunHistoryEntry, 'decision' | 'outcome' | 'by'>

export const repairOf = (run: WorkflowRun): RepairState => {
  if (!run.repair) throw new Error('The run repairs nothing')

  return run.repair
}

/** The step of the stage the run is on, once its action was looked at. */
export function currentStep(run: WorkflowRun): RepairStep | undefined {
  const key = run.definitionSnapshot.stages[run.stageIndex]?.key

  return run.repair?.steps.find((step) => step.stageKey === key)
}

/** Unique per try: a run's version is spent by the write that claims it. */
export const attemptOf = (run: WorkflowRun): string =>
  `${run._id.toHexString()}:${String(run.version)}`

const settled = (result: TransitionResult): RunState => {
  if (!result.ok) throw new Error(result.error)

  return result.state
}

function withStep(repair: RepairState, step: RepairStep): RepairState {
  const known = repair.steps.some((row) => row.stageKey === step.stageKey)

  return {
    ...repair,
    steps: known
      ? repair.steps.map((row) => (row.stageKey === step.stageKey ? step : row))
      : [...repair.steps, step],
  }
}

const entryOf = (run: WorkflowRun, step: RepairStep, to: RunStatus, now: Date, entry: Entry) =>
  push(run, { at: now, from: run.status, to, stageKey: step.stageKey, ...entry })

/** Stays on the stage. It keeps the claimed effect and has no deadline, so nothing retries it. */
export function hold(
  run: WorkflowRun,
  step: RepairStep,
  status: 'running' | 'waiting_approval',
  now: Date,
  entry?: Entry,
): RepairMove {
  const logged = entry !== undefined || status !== run.status

  return {
    repair: withStep(repairOf(run), step),
    state: stateFrom(run, logged ? entryOf(run, step, status, now, entry ?? {}) : run.history, {
      status,
      stageDeadlineAt: null,
      pendingEffectKey: run.pendingEffectKey ?? run.idempotencyKey,
    }),
  }
}

/** Ends the run here: no later stage starts. */
export function end(
  run: WorkflowRun,
  step: RepairStep,
  status: 'failed' | 'cancelled',
  reason: string,
  now: Date,
  entry: Entry = {},
): RepairMove {
  const effects = addEffect(run.completedEffects, run.idempotencyKey)

  return {
    repair: withStep(repairOf(run), step),
    state: settled(
      terminal(run, status, reason, now, effects, entryOf(run, step, status, now, entry)),
    ),
  }
}

export function offered(run: WorkflowRun, step: RepairStep, preview: RepairPreview, now: Date) {
  return hold(
    run,
    { stageKey: step.stageKey, action: step.action, phase: 'awaiting', preview },
    'waiting_approval',
    now,
  )
}

/** The target no longer needs the change, so there is nothing left to approve. */
export const unavailable = (run: WorkflowRun, step: RepairStep, reason: string, now: Date) =>
  end(run, { ...step, phase: 'unavailable', reason }, 'cancelled', 'repair_unavailable', now)

/** The change is in place; from here only a run of the target proves that it helped. */
export function applied(run: WorkflowRun, step: RepairStep, now: Date): RepairMove {
  const version = step.preview?.version ?? 0

  return hold(
    run,
    { ...step, phase: 'watching', leftVersion: versionAfter(version) },
    'running',
    now,
  )
}

/** Proved. The wait held no running slot, so a next stage lines up for one again. */
export function confirmed(run: WorkflowRun, step: RepairStep, at: Date, now: Date): RepairMove {
  const state = settled(
    advanceFrom(
      runIdOf(run),
      run,
      run.definitionSnapshot,
      {
        history: run.history,
        from: run.status,
        entry: { stageKey: step.stageKey, outcome: 'advance' },
      },
      addEffect(run.completedEffects, run.idempotencyKey),
      now,
    ),
  )

  return {
    repair: withStep(repairOf(run), { ...step, phase: 'confirmed', proofAt: at }),
    state: state.status === 'running' ? { ...state, status: 'queued' } : state,
  }
}

/** Whether the repair holds the run: only an offer nobody answered can be paused. */
export function repairHolds(run: WorkflowRun, wish: 'cancel' | 'pause'): boolean {
  if (run.repair?.steps.some((step) => step.phase === 'undoing')) return true
  const phase = currentStep(run)?.phase

  if (phase === undefined) return false

  return wish === 'cancel' ? BUSY_PHASES.includes(phase) : phase !== 'awaiting'
}

export const lastApplied = (repair: RepairState): RepairStep | undefined =>
  repair.steps.findLast((step) => APPLIED_PHASES.includes(step.phase))

/** A proven failure: with a change still in place the owner picks undo or keep; else the run ends. */
export function troubled(run: WorkflowRun, step: RepairStep, now: Date): RepairMove {
  const repair = withStep(repairOf(run), step)

  return lastApplied(repair)
    ? hold(run, step, 'waiting_approval', now, { outcome: 'fail' })
    : end(run, step, 'failed', 'repair_failed', now, { outcome: 'fail' })
}

export const undoing = (run: WorkflowRun, step: RepairStep, now: Date, by?: string): RepairMove =>
  hold(
    run,
    { ...step, phase: 'undoing', startedAt: now, attempt: attemptOf(run) },
    'running',
    now,
    by ? { decision: 'undo', by } : undefined,
  )

/** One change was taken back; the one before it is next, on the version this undo left. */
export function undone(run: WorkflowRun, step: RepairStep, now: Date): RepairMove {
  const back: RepairStep = { ...step, phase: 'undone', undoneAt: now }
  const repair = withStep(repairOf(run), back)
  const earlier = lastApplied(repair)

  if (!earlier) return end(run, back, 'failed', 'repair_undone', now)
  const chained = earlier.leftVersion === step.preview?.version
  const next: RepairStep = {
    ...earlier,
    ...(chained && step.leftVersion !== undefined
      ? { leftVersion: versionAfter(step.leftVersion) }
      : {}),
  }

  return undoing({ ...run, repair }, next, now)
}
