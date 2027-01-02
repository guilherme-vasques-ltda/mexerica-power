// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import type { MemoryProject } from './contract'

const empty: MemoryProject[] = []

export function useMemoryProjects(teamId: string) {
  const user = useCurrentUser()
  const key = [...queryKeys.team(teamId), 'local-projects', user?.id]
  const { data } = useQuery(
    {
      queryKey: key,
      queryFn: async () => (await window.api.projectMemory(teamId, { kind: 'list' })).projects,
      staleTime: 30_000,
      refetchOnWindowFocus: 'always',
      gcTime: 0,
      retry: false,
      enabled: Boolean(user) && Boolean(teamId) && typeof window.api?.projectMemory === 'function',
    },
    queryClient,
  )

  return {
    projects: data ?? empty,
    replace: (projects: MemoryProject[]) => queryClient.setQueryData(key, projects),
  }
}
