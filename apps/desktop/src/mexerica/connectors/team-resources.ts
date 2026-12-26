// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { queryOptions, useQuery } from '@tanstack/react-query'

import { api } from '../../api'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

/** One inventory for the workspace and the Connectors page, including sharing. */
export function useTeamConnectors(teamId: string) {
  return useQuery(
    queryOptions({
      queryKey: queryKeys.teamConnectors(teamId),
      queryFn: () => api.atlasListTeamConnectors(teamId),
      enabled: Boolean(teamId),
    }),
    queryClient,
  )
}

export function useGitlabNamespaces(teamId: string) {
  return useQuery(
    queryOptions({
      queryKey: queryKeys.gitlabNamespaces(teamId),
      queryFn: () => api.atlasListGitlabNamespaces(teamId),
      enabled: Boolean(teamId),
    }),
    queryClient,
  )
}

export function useDatabaseConnections(teamId: string) {
  return useQuery(
    queryOptions({
      queryKey: queryKeys.databaseConnections(teamId),
      queryFn: () => api.atlasListDatabaseConnections(teamId),
      enabled: Boolean(teamId),
    }),
    queryClient,
  )
}

/** A binding or access change can race the first read. Discard that response even
 * when there is no cached data yet. Panes observing the same write share its refetch. */
export async function refreshTeamResources(teamId: string, only?: 'databases') {
  const queryKey =
    only === 'databases' ? queryKeys.databaseConnections(teamId) : queryKeys.teamResources(teamId)

  await queryClient.cancelQueries({ queryKey })
  await queryClient.invalidateQueries({ queryKey }, { cancelRefetch: false })
}
