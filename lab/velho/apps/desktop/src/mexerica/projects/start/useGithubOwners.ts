import { queryOptions, useQuery } from '@tanstack/react-query'

import { queryClient } from '../../../lib/query/client'
import { queryKeys } from '../../../lib/query/keys'

export type GithubOwner = { installationId: number; accountLogin: string }

export function parseGithubOwners(value: unknown): GithubOwner[] {
  return (Array.isArray(value) ? value : []).flatMap((item: unknown) => {
    const entry = item as { installationId?: unknown; accountLogin?: unknown } | null

    return entry &&
      typeof entry.installationId === 'number' &&
      Number.isSafeInteger(entry.installationId) &&
      typeof entry.accountLogin === 'string' &&
      entry.accountLogin
      ? [{ installationId: entry.installationId, accountLogin: entry.accountLogin }]
      : []
  })
}

const githubOwnersQuery = (teamId: string) =>
  queryOptions({
    queryKey: [...queryKeys.team(teamId), 'github-owners'] as const,
    queryFn: async () => parseGithubOwners(await window.api.atlasListGithubInstallations(teamId)),
    staleTime: 60_000,
    retry: false,
  })

export function useGithubOwners(teamId: string): GithubOwner[] {
  const query = useQuery({ ...githubOwnersQuery(teamId), enabled: Boolean(teamId) }, queryClient)

  return query.data ?? []
}
