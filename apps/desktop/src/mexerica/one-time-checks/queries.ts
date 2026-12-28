import { queryOptions } from '@tanstack/react-query'

import { queryKeys } from '../../lib/query/keys.ts'
import { askHome, HomeError } from '../home/client.ts'

import { announcesChecks, parseChecks } from './contract.ts'

import type { CheckRow, NewCheck } from './contract.ts'

/** Every read is the viewer's own: under the team and the person. */
export const checkKeys = {
  all: (teamId: string, userId: string) =>
    [...queryKeys.team(teamId), 'one-time-checks', userId] as const,
  supported: (teamId: string, userId: string) =>
    [...checkKeys.all(teamId, userId), 'supported'] as const,
  list: (teamId: string, userId: string) => [...checkKeys.all(teamId, userId), 'list'] as const,
}

/**
 * Whether this team's server has them on. An old one (404) says no; any other failure throws, so the
 * last answer stays.
 */
async function checksSupported(teamId: string): Promise<boolean> {
  try {
    return announcesChecks(await askHome(teamId, { kind: 'capabilities' }))
  } catch (error) {
    if (error instanceof HomeError && error.status === 404) return false
    throw error
  }
}

async function readChecks(teamId: string): Promise<CheckRow[]> {
  const rows = parseChecks(await askHome(teamId, { kind: 'checks' }))

  if (!rows) throw new HomeError('Unexpected checks answer', 0)

  return rows
}

export const checksSupportedQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: checkKeys.supported(teamId, userId),
    queryFn: () => checksSupported(teamId),
    enabled: Boolean(teamId && userId),
    staleTime: 300_000,
    retry: false,
  })

export const checksQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: checkKeys.list(teamId, userId),
    queryFn: () => readChecks(teamId),
    enabled: Boolean(teamId && userId),
    refetchInterval: 30_000,
  })

export const createCheck = (teamId: string, check: NewCheck) =>
  askHome(teamId, { kind: 'createCheck', check })

export type CheckAction = 'approveCheck' | 'cancelCheck'

export const actOnCheck = (teamId: string, kind: CheckAction, checkId: string) =>
  askHome(teamId, { kind, checkId })
