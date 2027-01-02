// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { queryOptions } from '@tanstack/react-query'
import { createContext, useContext } from 'react'

import { api } from '../../api'
import { finalizeIncompleteTools } from '../../components/agent/panel/clientTools'
import { fromPersistedMessages } from '../../components/agent/panel/persistence'
import { INTERRUPTED_TOOL_MESSAGE } from '../../components/agent/panel/stall'
import { NOW, queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import type { Message, Tab } from '../../components/agent/panel/model'

export type HistoryPage = { first: number; before: number; messages: Message[] }
export type SearchHistory = {
  teamId?: string
  sessionId: string
  tabId: string
  page?: HistoryPage
  dismiss: () => void
}

export const SearchHistoryContext = createContext<SearchHistory | null>(null)

export function useSearchHistory(tab: Tab, teamId?: string) {
  const result = useContext(SearchHistoryContext)

  return result?.tabId === tab.id && result.sessionId === tab.sessionId && result.teamId === teamId
    ? result
    : null
}

/** Read-only: never splice a detached range into the transcript used for sync and sending. */
export async function readHistoryPage(
  teamId: string | undefined,
  sessionId: string,
  page: { before: number; limit: number },
): Promise<HistoryPage> {
  const result = await queryClient.fetchQuery(
    queryOptions({
      queryKey: queryKeys.messageWindow(teamId ?? '', sessionId, page.before, page.limit),
      queryFn: () => api.agentGetConversationMessages(sessionId, page, teamId),
      ...NOW,
      gcTime: 0,
      retryDelay: 150,
    }),
  )

  return {
    first: result.firstIndex,
    before: page.before,
    messages: finalizeIncompleteTools(
      fromPersistedMessages(result.messages),
      INTERRUPTED_TOOL_MESSAGE,
    ),
  }
}
