import { useQuery } from '@tanstack/react-query'

import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { parseOffer } from './parse.ts'

export function useQuickQuestionOffer(
  teamId: string,
  userId: string,
  refetchOnMount: boolean | 'always' = true,
) {
  return useQuery(
    {
      queryKey: queryKeys.quickQuestionOffer(teamId, userId),
      queryFn: async () => parseOffer(await window.api.mexericaQuickQuestionOffer(teamId)),
      enabled: Boolean(
        teamId &&
        userId &&
        typeof globalThis.window?.api?.mexericaQuickQuestionOffer === 'function',
      ),
      staleTime: 60_000,
      refetchOnMount,
    },
    queryClient,
  )
}

/** False while loading, on an older server and after a failed read: no entry is shown. */
export function useQuickQuestionOffered(teamId: string, userId: string): boolean {
  return Boolean(useQuickQuestionOffer(teamId, userId).data)
}
