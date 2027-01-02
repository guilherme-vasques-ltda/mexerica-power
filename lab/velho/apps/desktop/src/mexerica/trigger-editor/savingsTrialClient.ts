import { queryOptions } from '@tanstack/react-query'

import { queryKeys } from '../../lib/query/keys'
import { askHome, HomeError } from '../home/client'

import type { Item } from '../personal-tasks/contract'

type TrialRun = {
  at: string
  check: 'baseline' | 'wake' | 'skip' | 'unavailable'
  outcome?: 'news' | 'quiet' | 'inconclusive'
}
export type SavingsTrialReport = {
  id: string
  state: 'running' | 'finished'
  taskId: string
  maxRuns: number
  comparable: number
  avoidable: number
  missed: number
  unnecessaryWakes: number
  excluded: number
  readyToReview: boolean
  runs: TrialRun[]
}
export type SavingsTrialView = {
  eligible: boolean
  trial: { id: string; state: 'stopped' } | SavingsTrialReport | null
}

/** An answer this app cannot read is a failed load, never an empty trial. */
export function parseSavingsTrial(value: unknown): SavingsTrialView {
  const view = value as SavingsTrialView | null
  const trial = view?.trial
  const known =
    trial === null ||
    (typeof trial?.id === 'string' &&
      (trial.state === 'stopped' ||
        ((trial.state === 'running' || trial.state === 'finished') &&
          typeof trial.taskId === 'string' &&
          typeof trial.comparable === 'number' &&
          typeof trial.avoidable === 'number' &&
          Array.isArray(trial.runs))))

  if (typeof view?.eligible !== 'boolean' || !known)
    throw new HomeError('Unexpected savings trial answer', 0)

  return view
}

export const savingsTrialQuery = (teamId: string, triggerId: string) =>
  queryOptions({
    queryKey: [...queryKeys.team(teamId), 'savings-trial', triggerId],
    queryFn: async () => {
      try {
        return parseSavingsTrial(await askHome(teamId, { kind: 'savingsTrial', triggerId }))
      } catch (error) {
        if (error instanceof HomeError && error.status === 404) return null
        throw error
      }
    },
    refetchInterval: 30_000,
  })

/** Only a task that can still go from open to done: a repeating one always stays open. */
export const openTaskChoices = (items: Item[]) =>
  items
    .filter(
      (item) =>
        !item.archivedAt && !item.completedAt && !item.repeat && item.type !== 'appointment',
    )
    .map(({ id, title }) => ({ value: id, label: title }))
