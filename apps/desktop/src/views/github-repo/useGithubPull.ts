// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { queryOptions, useQuery } from '@tanstack/react-query'

import { api } from '../../api'
import { useWorkspaceTab } from '../../hooks/useWorkspaceTab'
import { STALE_MS } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { useRefreshKey } from '../../lib/query/tabQuery'

import type { GithubRepository } from '../../types'

function githubPullQuery(
  teamId: string,
  installationId: number,
  repo: GithubRepository,
  pullNumber: number,
) {
  const [owner] = repo.fullName.split('/')

  return queryOptions({
    queryKey: queryKeys.githubPull(teamId, installationId, repo.fullName, pullNumber),
    queryFn: () => api.atlasGetGithubPull(teamId, installationId, owner, repo.name, pullNumber),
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
  const options = githubPullQuery(teamId, installationId, repo, pullNumber)
  const query = useQuery({
    ...options,
    refetchInterval: isActive ? STALE_MS : false,
    refetchOnMount: 'always',
  })

  useRefreshKey(query, refreshKey)

  return { query, queryKey: options.queryKey }
}
