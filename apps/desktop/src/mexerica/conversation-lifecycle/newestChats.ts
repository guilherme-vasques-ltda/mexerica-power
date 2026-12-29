import { queryOptions, skipToken } from '@tanstack/react-query'

import { queryKeys } from '../../lib/query/keys.ts'

import type { AgentConversation } from '../../api/agent-types.ts'

/**
 * The newest Chats while a first listing still reads its later pages. Never the list itself, which
 * has no rows until it holds them all; nobody asks for these, so only that listing writes them.
 */
export const newestChatsQuery = (teamId: string) =>
  queryOptions<AgentConversation[]>({
    queryKey: [...queryKeys.agentSessions(teamId), 'newest'],
    queryFn: skipToken,
  })
