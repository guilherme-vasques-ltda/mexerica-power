// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { queryOptions, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { api } from '../../api'
import { isAccountGone, parseAtlasError } from '../../api/errors'
import { useWorkspaceTab } from '../../hooks/useWorkspaceTab'
import { queryKeys } from '../../lib/query/keys'

import type { GithubRepository } from '../../types'

const UNAVAILABLE_CODES = new Set([
  'unauthorized',
  'forbidden',
  'not_found',
  'route_not_found',
  'legal_consent_required',
  'pull_forbidden',
  'pull_not_found',
  'repo_forbidden',
  'repo_not_found',
  'github_installation_access_denied',
  'github_installation_not_bound',
  'github_installation_not_found',
])

function githubPullQuery(
  teamId: string,
  installationId: number,
  repo: GithubRepository,
  pullNumber: number,
) {
  const [owner] = repo.fullName.split('/')

  return queryOptions({
    queryKey: queryKeys.githubPull(teamId, installationId, repo.fullName, pullNumber),
    queryFn: async () => {
      try {
        return await api.atlasGetGithubPull(teamId, installationId, owner, repo.name, pullNumber)
      } catch (error) {
        const { code, message } = parseAtlasError(error)

        // A refusal replaces any previously loaded details in the cache.
        if (
          UNAVAILABLE_CODES.has(code ?? '') ||
          /^HTTP 40[134]$/.test(message) ||
          isAccountGone(error)
        ) {
          return null
        }
        throw error
      }
    },
    refetchOnMount: 'always',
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
  const {
    data: pull,
    isError,
    fetchStatus,
    refetch,
  } = useQuery({
    ...options,
    refetchInterval: isActive ? 30_000 : false,
  })
  const [settledRefreshKey, setSettledRefreshKey] = useState(refreshKey)
  const manualRefreshPending = settledRefreshKey !== refreshKey

  useEffect(() => {
    if (!manualRefreshPending) return

    let active = true

    void refetch().then(() => {
      if (active) setSettledRefreshKey(refreshKey)
    })

    return () => {
      active = false
    }
  }, [manualRefreshPending, refetch, refreshKey])

  return {
    pull,
    pullKey: JSON.stringify(options.queryKey),
    failed: isError || pull === null,
    refreshing: manualRefreshPending || fetchStatus !== 'idle',
    reload: () => void refetch(),
  }
}
