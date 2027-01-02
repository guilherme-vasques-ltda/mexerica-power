// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { infiniteQueryOptions, useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { queryClient } from '../../../lib/query/client'
import { request } from '../client'
import { bergaCapabilitiesQuery, bergaKeys } from '../queries'

import { parseHistory } from './parse-history'

import type { HistoryFilter } from './history-types'

/** The server lists what was done in the person's name (`history: 1`); an older one hides it. */
export function useBergaHistory(teamId: string): boolean {
  const userId = useCurrentUser()?.id ?? ''
  const check = useQuery(
    { ...bergaCapabilitiesQuery(teamId, userId), enabled: Boolean(teamId && userId) },
    queryClient,
  )

  return Boolean(teamId && userId) && !check.isError && check.data?.history === true
}

export const historyQuery = (teamId: string, userId: string, filter: HistoryFilter) =>
  infiniteQueryOptions({
    queryKey: [...bergaKeys.all(teamId, userId), 'history', filter] as const,
    queryFn: async ({ pageParam }) =>
      parseHistory(
        await request(teamId, {
          kind: 'history',
          filter,
          ...(pageParam ? { cursor: pageParam } : {}),
        }),
      ),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    retry: false,
  })
