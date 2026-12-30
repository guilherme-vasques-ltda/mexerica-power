// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '../../api'
import { isNotFound, parseAtlasError } from '../../api/errors'
import { useWorkspaceTab } from '../../hooks/useWorkspaceTab'
import { STALE_MS } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { useRefreshKey } from '../../lib/query/tabQuery'

import type { GithubPRDetail, GithubRepository } from '../../types'
import type { QueryClient } from '@tanstack/react-query'

const ACCESS_ERRORS = new Set([
  'forbidden',
  'unauthorized',
  'github_installation_access_denied',
  'github_installation_not_bound',
  'github_installation_not_found',
  'pull_not_found',
  'pull_forbidden',
])

function pullInaccessible(error: unknown) {
  return (
    error != null && (ACCESS_ERRORS.has(parseAtlasError(error).code ?? '') || isNotFound(error))
  )
}

function githubPullQuery(
  client: QueryClient,
  teamId: string,
  installationId: number,
  repo: GithubRepository,
  pullNumber: number,
) {
  const [owner] = repo.fullName.split('/')
  const queryKey = queryKeys.githubPull(teamId, installationId, repo.fullName, pullNumber)

  return queryOptions({
    queryKey,
    queryFn: async ({ signal }): Promise<GithubPRDetail | null> => {
      try {
        return await api.atlasGetGithubPull(teamId, installationId, owner, repo.name, pullNumber)
      } catch (error) {
        if (!signal.aborted && pullInaccessible(error)) {
          // A later connection failure must not bring back data read before access was lost.
          client.setQueryData<GithubPRDetail | null>(queryKey, null)
          client.removeQueries({ queryKey: queryKeys.githubPullReview(queryKey), exact: true })
        }
        throw error
      }
    },
  })
}

export function useGithubPull(
  teamId: string,
  installationId: number,
  repo: GithubRepository,
  pullNumber: number,
  refreshKey: number,
) {
  const { isActive } = useWorkspaceTab()
  const client = useQueryClient()
  const options = githubPullQuery(client, teamId, installationId, repo, pullNumber)
  const query = useQuery({
    ...options,
    refetchInterval: isActive ? STALE_MS : false,
    refetchOnMount: 'always',
  })

  useRefreshKey(query, refreshKey)

  return { query, queryKey: options.queryKey }
}
