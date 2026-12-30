// A savings trial watches one condition while the existing automation keeps running.
export const MAX_TRIAL_RUNS = 20
const TRIAL_LIFETIME_MS = 30 * 86_400_000

export type TrialCheck = 'baseline' | 'wake' | 'skip' | 'unavailable'
export type TrialOutcome = 'news' | 'quiet' | 'inconclusive'
export type TrialRun = { messageId: string; at: Date; check: TrialCheck; outcome?: TrialOutcome }

export type SavingsTrial = {
  id: string
  revision: number
  taskId: string
  startedAt: Date
  last?: { at: Date; completed?: boolean }
  paused?: true
  runs: TrialRun[]
}

export function trialFinished(trial: SavingsTrial, now: Date): boolean {
  return (
    trial.runs.length >= MAX_TRIAL_RUNS ||
    now.getTime() >= trial.startedAt.getTime() + TRIAL_LIFETIME_MS
  )
}

export function trialCheck(trial: SavingsTrial, completed: boolean): TrialCheck {
  const prior = trial.last?.completed

  if (prior === undefined) return 'baseline'

  return !prior && completed ? 'wake' : 'skip'
}

/** A read that failed keeps the last known state, as a saved check does. */
export function trialReading(trial: SavingsTrial, at: Date, completed: boolean | undefined) {
  const known = completed ?? trial.last?.completed

  return {
    check: completed === undefined ? ('unavailable' as const) : trialCheck(trial, completed),
    last: { at, ...(known === undefined ? {} : { completed: known }) },
  }
}

export function trialReport(trial: SavingsTrial) {
  let comparable = 0
  let avoidable = 0
  let missed = 0
  let matchedNews = 0
  let unnecessaryWakes = 0

  for (const run of trial.runs) {
    if (
      (run.check !== 'wake' && run.check !== 'skip') ||
      (run.outcome !== 'quiet' && run.outcome !== 'news')
    )
      continue
    comparable++
    if (run.check === 'skip' && run.outcome === 'quiet') avoidable++
    if (run.check === 'skip' && run.outcome === 'news') missed++
    if (run.check === 'wake' && run.outcome === 'quiet') unnecessaryWakes++
    if (run.check === 'wake' && run.outcome === 'news') matchedNews++
  }

  return {
    comparable,
    avoidable,
    missed,
    matchedNews,
    unnecessaryWakes,
    excluded: trial.runs.length - comparable,
    readyToReview: missed === 0 && avoidable > 0 && matchedNews > 0,
  }
}
