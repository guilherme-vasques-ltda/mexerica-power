import { queryOptions, useQuery } from '@tanstack/react-query'

import { api } from '../api'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { queryKeys } from '../lib/query/keys'

import { parseBoxProviders } from './box-providers'

const REFRESH_MS = 30_000

export function boxCapabilityQuery(userId: string | undefined) {
  return queryOptions({
    queryKey: queryKeys.boxCapability(userId),
    queryFn: async () => {
      const list = await api.boxListDevices()

      return {
        deployment: list.boxAvailable === true,
        teamAccountOnly: list.boxTeamAccountOnly === true,
        providers: parseBoxProviders(list),
      }
    },
    staleTime: REFRESH_MS,
    gcTime: 0,
    retry: false,
    refetchInterval: REFRESH_MS,
  })
}

function useCapability() {
  const user = useCurrentUser()
  const query = useQuery(boxCapabilityQuery(user?.id))

  return query.isError ? undefined : query.data
}

/** Whether the server's own account makes Boxes, with its plans and free Box. */
export function useBoxCapability(): boolean | undefined {
  return useCapability()?.deployment
}

/** Whether Boxes go only on the team's own instabox accounts, billed by instabox. */
export function useBoxTeamAccountOnly(): boolean {
  return useCapability()?.teamAccountOnly === true
}

/** Whether a team can connect an instabox account and make Boxes on it. */
export function useInstaboxOffered(): boolean {
  const capability = useCapability()

  return capability?.deployment === true || capability?.teamAccountOnly === true
}
