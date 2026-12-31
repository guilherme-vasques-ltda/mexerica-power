import { useQuery } from '@tanstack/react-query'

import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { newestChatsQuery } from '../conversation-lifecycle/newestChats'

import type { AgentConversation } from '../../api/agent-types'

/** `partial`: only the newest rows have arrived. */
export type Listing = 'loading' | 'partial' | 'failed' | 'ready'

export type TeamChats = {
  own: AgentConversation[] | undefined
  chats: AgentConversation[]
  listing: Listing
  retryListing: () => void
}

/** The sidebar's list, with its first rows while the later pages are still being read. */
export function useTeamChats(teamId: string): TeamChats {
  const { data: own, isError, refetch } = useAgentSessions(teamId)
  const { data: newest } = useQuery(newestChatsQuery(teamId))
  let listing: Listing = own ? 'ready' : newest ? 'partial' : 'loading'

  // A failed refresh keeps the list already read.
  if (isError && !own) listing = 'failed'

  return {
    own,
    chats: own ?? newest ?? [],
    listing,
    retryListing: () => void refetch?.(),
  }
}
