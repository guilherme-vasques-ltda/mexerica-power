import { useQuery } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import type { TeamNoticeState } from '../../../shared/mexerica/team-notice'

const REFRESH_MS = 5 * 60_000

export const teamNoticeKey = (teamId: string) => [...queryKeys.team(teamId), 'mexerica-notice']

const inForce = (state: TeamNoticeState): TeamNoticeState =>
  state.notice && Date.parse(state.notice.until) <= Date.now() ? { ...state, notice: null } : state

/** The team's notice; an older server answers with an error, and nothing shows. */
export const useTeamNotice = (teamId: string) =>
  useQuery(
    {
      queryKey: teamNoticeKey(teamId),
      queryFn: () => window.api.mexericaTeamNotice(teamId),
      staleTime: 60_000,
      refetchInterval: REFRESH_MS,
      refetchOnWindowFocus: true,
      retry: false,
      select: inForce,
    },
    queryClient,
  )

const closedKey = (teamId: string) => `mexerica.teamNotice.closed.${teamId}`
const listeners = new Set<() => void>()

export function closeTeamNotice(teamId: string, revision: string): void {
  writeLocalStorage(closedKey(teamId), revision)
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

/** The revision this device closed: another notice has another one, and shows again. */
export const useClosedTeamNotice = (teamId: string) =>
  useSyncExternalStore(subscribe, () => readLocalStorage(closedKey(teamId)))
