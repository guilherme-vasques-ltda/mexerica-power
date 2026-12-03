import { queryOptions, useQuery } from '@tanstack/react-query'

import { api } from '../api'
import { queryKeys } from '../lib/query/keys'

export function googleConnectionStatus(teamId: string) {
  return queryOptions({
    queryKey: queryKeys.teamGoogleClient(teamId),
    queryFn: () => api.atlasGetTeamGoogleClient(teamId),
  })
}

export function useGoogleConnectionStatus(teamId: string) {
  const { data, isError } = useQuery(googleConnectionStatus(teamId))

  return isError ? undefined : data
}
