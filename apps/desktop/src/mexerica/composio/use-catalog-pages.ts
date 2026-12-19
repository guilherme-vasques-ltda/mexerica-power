import { useInfiniteQuery, useQuery } from '@tanstack/react-query'

import { api } from '../../api'
import { queryClient } from '../../lib/query/client'

import { warmingRetry } from './catalog-warming'
import { catalogKey } from './use-catalog'

import type { CatalogPageQuery } from './pages-contract'

/** Pages and counts already read stay at hand, so switching categories back shows them at once. */
const KEPT_MS = 5 * 60 * 1000

const keyOf = (query: Omit<CatalogPageQuery, 'cursor'>) => [
  query.q ?? '',
  query.category ?? '',
  query.order.join(','),
  query.hide.join(','),
  query.only?.join(',') ?? '*',
]

/** Every category's count for the search, from the server, without reading the list. */
export function useCatalogCounts(
  teamId: string,
  query: Omit<CatalogPageQuery, 'cursor' | 'category'>,
  enabled: boolean,
) {
  return useQuery(
    {
      enabled,
      queryKey: [...catalogKey(teamId), 'counts', ...keyOf(query)],
      queryFn: () => api.atlasCatalogCounts(query),
      staleTime: KEPT_MS,
      ...warmingRetry,
    },
    queryClient,
  )
}

/** One category's services (or every category's, in order), a page at a time as the grid scrolls. */
export function useCatalogPages(
  teamId: string,
  query: Omit<CatalogPageQuery, 'cursor'>,
  enabled: boolean,
) {
  return useInfiniteQuery(
    {
      enabled,
      queryKey: [...catalogKey(teamId), 'pages', ...keyOf(query)],
      queryFn: ({ pageParam }) => api.atlasCatalogPage({ ...query, cursor: pageParam }),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (last) => last.nextCursor ?? undefined,
      staleTime: KEPT_MS,
      ...warmingRetry,
    },
    queryClient,
  )
}

/** One answer the grid reads whole: every category's first few, or a short list of services. */
export function useCatalogPick(
  teamId: string,
  query: Omit<CatalogPageQuery, 'cursor' | 'category'>,
  enabled: boolean,
) {
  return useQuery(
    {
      enabled,
      queryKey: [...catalogKey(teamId), 'pick', ...keyOf(query), String(query.per ?? '')],
      queryFn: () => api.atlasCatalogPage(query),
      staleTime: KEPT_MS,
      ...warmingRetry,
    },
    queryClient,
  )
}
