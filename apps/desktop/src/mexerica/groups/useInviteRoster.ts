// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'

import { queryClient } from '../../lib/query/client'
import { teamMembersQuery } from '../../lib/query/team'

/** Recheck each time the picker opens, including when the popup stays mounted between openings. */
export function useInviteRoster(teamId: string, open = true) {
  const query = useQuery(
    {
      ...teamMembersQuery(teamId),
      enabled: open && !!teamId,
      staleTime: 0,
      retry: false,
      refetchInterval: open ? 30_000 : false,
    },
    queryClient,
  )

  return {
    members: query.isError || !open ? null : (query.data ?? null),
    retryMembers: query.isError ? () => void query.refetch() : undefined,
  }
}
