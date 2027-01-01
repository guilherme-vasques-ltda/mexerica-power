import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'

import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

/** The channels open to the team that the viewer is not in; `available` once the server says it lists them. */
export function useOpenChannels(teamId: string, search = '', fresh = false) {
  const query = useInfiniteQuery(
    {
      queryKey: queryKeys.openChannels(teamId, search),
      queryFn: async ({ pageParam }) =>
        (await window.api.mexericaOpenChannels?.(teamId, search, pageParam)) ?? null,
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (page) => page?.nextCursor ?? undefined,
      enabled: Boolean(teamId),
      staleTime: fresh ? 0 : 300_000,
      placeholderData: keepPreviousData,
      retry: false,
    },
    queryClient,
  )
  const pages = query.data?.pages

  return {
    ...query,
    available: Boolean(pages?.[0]),
    channels: pages?.flatMap((page) => page?.channels ?? []),
  }
}
