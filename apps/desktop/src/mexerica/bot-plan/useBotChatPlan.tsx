import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'

import { api } from '../../api.ts'
import { queryKeys } from '../../lib/query/keys.ts'

import { readBotChatPlan } from './chatPlan.ts'
import { PlanStrip } from './PlanStrip.tsx'

import type { ReactNode } from 'react'

const POLL_MS = 3_000

/**
 * The Bot's checklist in its owner's private 1:1 chat, in the strip above the composer while a
 * turn runs. The server decides whether the running turn is this chat's, so a group, an outside
 * chat or a Task never gets here a plan of its own. A read that is refused, a turn that ended
 * and a chat that was left each drop what was last read at once: nothing is kept to show later.
 */
export function useBotChatPlan({
  teamId,
  channelId,
  enabled,
  turnActive,
}: {
  teamId: string
  channelId: string
  enabled: boolean
  turnActive: boolean
}): { strip: ReactNode } {
  const queryClient = useQueryClient()
  const reading = enabled && turnActive
  const { data, isError, refetch } = useQuery({
    queryKey: queryKeys.botChatPlan(teamId, channelId),
    queryFn: async () => readBotChatPlan(await api.agentGetBotChatPlan(channelId, teamId)),
    enabled: reading,
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchInterval: (query) => (query.state.status === 'error' ? false : POLL_MS),
  })

  useEffect(() => {
    if (reading) void refetch()
  }, [reading, refetch])
  useEffect(() => {
    if (!reading)
      queryClient.removeQueries({ queryKey: queryKeys.botChatPlan(teamId, channelId), exact: true })
  }, [reading, queryClient, teamId, channelId])
  const plan = reading && !isError ? data : null

  return { strip: plan?.state === 'live' ? <PlanStrip items={plan.items} /> : null }
}
