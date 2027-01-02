// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../api'
import { queryKeys } from '../../lib/query/keys'

import { takeMemoryOpening } from './openMemory'

import type { Owner } from './queries'
import type { AgentMemoryScope } from '../../api'

/** The memory opened from a chat, which may be on a page of the list not loaded yet. */
export function useMemoryOpening({ teamId, userId }: Owner, scope: AgentMemoryScope) {
  const [id, setId] = useState(() => takeMemoryOpening(scope))
  // Under `memoryScope`, so a change to the memory reads it again.
  const read = useQuery({
    queryKey: [...queryKeys.memoryScope(teamId, scope), 'opened', id, userId],
    queryFn: () => api.agentGetMemory(id ?? '', teamId, scope),
    enabled: id !== undefined,
    networkMode: 'always',
    gcTime: 0,
    staleTime: 0,
    retry: false,
  })

  return {
    memory: id !== undefined && !read.isError ? read.data : undefined,
    error: id === undefined ? null : read.error,
    retry: () => void read.refetch(),
    close: () => setId(undefined),
  }
}
