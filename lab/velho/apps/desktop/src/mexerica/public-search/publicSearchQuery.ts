import { useQuery } from '@tanstack/react-query'

import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import type { PublicSearchScope } from '../../../shared/mexerica/public-search'

export function publicSearchSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.api?.mexericaPublicSearchAvailable === 'function' &&
    typeof window.api.mexericaPublicSearchPreview === 'function' &&
    typeof window.api.mexericaPublicSearchConfirm === 'function'
  )
}

/** The server's yes for this chat; an older server, a no or any failure keeps the action hidden. */
export function usePublicSearchAvailable(scope: PublicSearchScope | undefined): boolean {
  const supported = publicSearchSupported()
  const query = useQuery(
    {
      queryKey: [
        ...queryKeys.team(scope?.teamId ?? ''),
        'public-search',
        scope?.sessionId ?? '',
      ] as const,
      queryFn: () =>
        scope ? window.api.mexericaPublicSearchAvailable(scope) : Promise.resolve(false),
      enabled: Boolean(scope) && supported,
      staleTime: 60_000,
      retry: false,
      refetchOnWindowFocus: false,
    },
    queryClient,
  )

  return Boolean(scope) && supported && query.data === true
}
