import { useQuery } from '@tanstack/react-query'

import { agentSessionsQuery } from '../../components/sidebar/agentSessions'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { queryClient } from '../../lib/query/client'

import type { AgentConversation } from '../../api/agent-types'

export const ownsVoiceBot = (userId: string, row?: AgentConversation) =>
  Boolean(
    userId &&
    row &&
    !row.archivedAt &&
    !row.group &&
    !row.readOnly &&
    (row.berga || isBotRow(row)) &&
    (row.isOwner === true || (row.isOwner !== false && row.owner?.id === userId)),
  )

export function useVoiceBots(teamId: string, enabled = true) {
  return useQuery(
    { ...agentSessionsQuery(teamId), enabled: enabled && Boolean(teamId) },
    queryClient,
  )
}

export function useOwnVoiceBot(userId: string, teamId: string, botId: string, enabled: boolean) {
  const { data } = useQuery(
    {
      queryKey: ['user', userId, 'voice-bot-owner', teamId, botId],
      queryFn: async () =>
        ownsVoiceBot(
          userId,
          await window.api.agentGetConversation(botId, teamId, {
            tail: 1,
            messages: 'omit',
            runtimeState: 'omit',
          }),
        ),
      enabled: enabled && Boolean(userId && teamId && botId),
    },
    queryClient,
  )

  return enabled ? data : false
}
