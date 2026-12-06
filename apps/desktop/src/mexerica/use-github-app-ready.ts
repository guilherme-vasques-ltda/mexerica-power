import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'

import { api } from '../api'
import { useTeamRole } from '../hooks/useTeamRole'
import { queryClient } from '../lib/query/client'

import { noteNativeProbe } from './native-readiness'

const REFRESH_MS = 5 * 60 * 1000

/**
 * Asks the server whether the GitHub App is configured (administrators only: the address is
 * theirs to read) and files the answer, so the native card hides while it is not and comes back
 * on its own when it is.
 */
export function useGithubAppProbe(teamId: string | undefined): void {
  const isAdmin = useTeamRole(teamId ?? '') === 'ADMINISTRATOR'
  const ready = useQuery(
    {
      queryKey: ['github-app-ready', teamId],
      queryFn: () => api.atlasGithubAppReady(teamId!),
      enabled: isAdmin && Boolean(teamId),
      staleTime: REFRESH_MS,
      refetchInterval: REFRESH_MS,
      retry: false,
    },
    queryClient,
  ).data

  useEffect(() => {
    if (ready !== undefined) noteNativeProbe('github', ready)
  }, [ready])
}
