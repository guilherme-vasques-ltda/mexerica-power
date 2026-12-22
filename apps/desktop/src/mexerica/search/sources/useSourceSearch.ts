import { useQueries } from '@tanstack/react-query'
import { useMemo } from 'react'

import { queryClient } from '../../../lib/query/client'

import { searchSource } from './searches'
import { NO_SOURCES, SOURCE_KEYS } from './types'

import type { SourceSearch } from './types'

/** From how many characters the sources are searched. */
const SOURCE_MIN = 2

/** Every source at once, each with its own answer, so a slow one never holds the others. */
export function useSourceSearch({
  teamId,
  userId,
  query,
  enabled,
}: {
  teamId: string
  userId: string
  query: string
  enabled: boolean
}): SourceSearch {
  const typed = query.trim()
  const on = enabled && typed.length >= SOURCE_MIN
  const answers = useQueries(
    {
      queries: SOURCE_KEYS.map((key) => ({
        queryKey: ['user', userId, 'mexerica-search-source', teamId, key, typed],
        queryFn: () => searchSource(key, { teamId, userId }, typed),
        enabled: on,
        // Never kept: what the person may see can change between two searches.
        gcTime: 0,
        staleTime: 0,
        retry: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      })),
    },
    queryClient,
  )

  return useMemo(() => {
    if (!on) return NO_SOURCES
    const having = (is: (answer: (typeof answers)[number]) => boolean) =>
      SOURCE_KEYS.filter((_key, at) => is(answers[at]))

    return {
      groups: SOURCE_KEYS.flatMap((key, at) => {
        const found = answers[at].data

        return found ? [{ key, found }] : []
      }),
      pending: having((answer) => answer.isFetching),
      failed: having((answer) => answer.isError && !answer.isFetching),
      retry: () => {
        for (const answer of answers) if (answer.isError) void answer.refetch()
      },
    }
  }, [on, answers])
}
