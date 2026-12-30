import { api } from '../../api'
import { botOfChannel } from '../../components/channels/botChats'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import type { AgentConversation } from '../../api/agent-types'

export type Chat = AgentConversation & { generalAccess?: string; participantIds?: string[] }

export function privateOwner(row: Chat, teamId: string, userId: string) {
  return (
    row.teamId === teamId &&
    row.isOwner === true &&
    row.owner?.id === userId &&
    row.generalAccess === 'none' &&
    !row.participantIds?.some((id) => id !== userId)
  )
}

export function privateBot(row: Chat, teamId: string, userId: string) {
  const bot = botOfChannel(row)

  if (!bot || row.kind !== 'channel' || row.readOnly !== false || row.archivedAt || row.external)
    return null
  if (!privateOwner(row, teamId, userId)) return null

  return row.agentSessionIds?.length === 1 && row.agentSessionIds[0] === bot ? bot : null
}

// The sidebar can retain an older page. Read the selected chat again without its transcript.
export function privateDestination(teamId: string, userId: string, id: string, ownDraft = false) {
  return queryClient.query({
    queryKey: [
      ...queryKeys.reviewDestination(teamId, userId, id),
      ...(ownDraft ? ['todoist'] : []),
    ],
    queryFn: async () => {
      const row = await api.agentGetConversation(id, teamId, {
        tail: 1,
        messages: 'omit',
        runtimeState: 'omit',
      })

      if (ownDraft && (row.externalBotDirect || row.activitySource?.linkedSlackThread)) return null

      return row.sessionId === id ? privateBot(row, teamId, userId) : null
    },
    staleTime: 0,
    gcTime: 0,
    retry: false,
  })
}
