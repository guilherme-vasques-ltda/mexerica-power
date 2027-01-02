import { useQuery } from '@tanstack/react-query'

import { api } from '../../api'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

export type FurtherBot = { sessionId: string; title: string }

/** The person's own Agents in this team, read again when the preview opens. */
export function useFurtherBots(teamId: string, userId: string) {
  return useQuery(
    {
      queryKey: queryKeys.quickQuestionBots(teamId, userId),
      queryFn: async (): Promise<FurtherBot[]> => {
        const found: FurtherBot[] = []
        const seen = new Set<string>()
        let cursor: string | undefined

        do {
          if (cursor) {
            if (seen.has(cursor)) break
            seen.add(cursor)
          }
          const page = await api.agentListConversations(teamId, {
            scope: 'mine',
            limit: 100,
            archived: 'exclude',
            sort: 'activity',
            ...(cursor ? { cursor } : {}),
          })

          for (const row of page.conversations) {
            if (row.isOwner && isBotRow(row) && !row.archivedAt)
              found.push({ sessionId: row.sessionId, title: row.title || row.sessionId })
          }
          cursor = page.nextCursor ?? undefined
        } while (cursor)

        return found
      },
      staleTime: 0,
      retry: false,
    },
    queryClient,
  )
}
