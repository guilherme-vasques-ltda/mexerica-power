import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'

import { api } from '../../api.ts'
import { queryClient } from '../../lib/query/client.ts'
import { queryKeys } from '../../lib/query/keys.ts'

import { readWorkPlan } from './workModel.ts'

import type { WorkPlan } from './workModel.ts'

const POLL_MS = 3_000
/** The answer is stored just after its turn ends, so the end is read once more. */
const SETTLE_MS = 2_000

/**
 * The conversation's last checklist, read from the server while its section is on screen, so it
 * does not depend on which messages are loaded. A server without the read, or a person who lost
 * the conversation, answers an error: nothing is shown, not even what was read before.
 */
export function useWorkPlan(
  teamId: string,
  sessionId: string,
  turnActive: boolean,
  enabled = true,
): WorkPlan | null {
  const { data, isError, refetch } = useQuery(
    {
      queryKey: queryKeys.workPlan(teamId, sessionId),
      queryFn: async () => readWorkPlan(await api.agentGetWorkPlan(sessionId, teamId)),
      enabled,
      retry: false,
      staleTime: 0,
      gcTime: 0,
      refetchInterval: (query) =>
        (turnActive || query.state.data?.running) && query.state.status !== 'error'
          ? POLL_MS
          : false,
    },
    queryClient,
  )

  useEffect(() => {
    if (!enabled) return
    const timer = window.setTimeout(() => void refetch(), SETTLE_MS)

    return () => window.clearTimeout(timer)
  }, [enabled, turnActive, refetch])

  return !enabled || isError ? null : (data ?? null)
}
