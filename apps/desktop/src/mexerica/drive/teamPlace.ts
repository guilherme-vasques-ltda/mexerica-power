import { useQuery } from '@tanstack/react-query'

import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

// The list has no place of its own: the last team document seen says where the team's are.
const teamPlaceKey = (teamId: string, userId: string) => [
  ...queryKeys.team(teamId),
  'drive',
  userId,
  'team-on-own-computer',
]

export function noteTeamPlace(teamId: string, userId: string, mine: boolean | undefined) {
  if (mine !== undefined) queryClient.setQueryData(teamPlaceKey(teamId, userId), mine)
}

export function useTeamPlace(teamId: string, userId: string) {
  return useQuery(
    {
      queryKey: teamPlaceKey(teamId, userId),
      queryFn: () => false,
      staleTime: Infinity,
      gcTime: Infinity,
    },
    queryClient,
  ).data
}
