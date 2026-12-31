import { queryOptions } from '@tanstack/react-query'

import { queryKeys } from '../../lib/query/keys'
import { askHome, HomeError } from '../home/client'

import type { GoalRow } from './contract'

export type GoalList = { goals: GoalRow[]; sources: { id: string; name?: string }[] }
export const goalKey = (teamId: string, userId: string) =>
  [...queryKeys.team(teamId), 'goals', userId] as const

async function readGoals(teamId: string): Promise<GoalList | null> {
  try {
    const value = (await askHome(teamId, { kind: 'goals' })) as GoalList | null

    if (!value || !Array.isArray(value.goals) || !Array.isArray(value.sources))
      throw new HomeError('Unexpected goals response', 0)

    return value
  } catch (error) {
    if (error instanceof HomeError && error.status === 404) return null
    throw error
  }
}

export const goalsQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: goalKey(teamId, userId),
    queryFn: () => readGoals(teamId),
    enabled: Boolean(teamId && userId),
    refetchInterval: (query) => (query.state.data === null ? false : 60_000),
  })
