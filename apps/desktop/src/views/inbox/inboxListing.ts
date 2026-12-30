// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { queryOptions } from '@tanstack/react-query'

import { api } from '../../api.ts'
import { onInputRequestsRefresh } from '../../lib/inputRequestRefresh.ts'
import { queryClient } from '../../lib/query/client.ts'
import { queryKeys } from '../../lib/query/keys.ts'
import { readAgain } from '../../lib/query/readAgain.ts'
import { pruneClosedDrafts } from '../../mexerica/question-drafts/closed.ts'
import { keptSnapshot } from '../../mexerica/question-drafts/kept.ts'

import type { AgentConversation } from '../../api/agent-types'

// Bounded, as the other listings are: a cursor never repeats a page.
const MAX_PAGES = 10

/** Every page of the team's readable conversations with an open question. */
async function listPending(teamId: string, signal: AbortSignal): Promise<AgentConversation[]> {
  const conversations: AgentConversation[] = []
  const kept = keptSnapshot()
  let cursor: string | undefined

  for (let page = 0; page < MAX_PAGES; page++) {
    const listed = await api.agentListConversations(teamId, {
      scope: 'team',
      pendingDecision: true,
      // A chat answers its Bot's setup questions too; the Inbox sets those aside itself.
      includeOnboarding: true,
      archived: 'exclude',
      limit: 100,
      cursor,
    })

    conversations.push(...listed.conversations)
    const next = listed.nextCursor ?? undefined

    if (!next) {
      if (kept && !listed.hasMore)
        void pruneClosedDrafts(
          kept,
          teamId,
          conversations,
          (sessionId) =>
            api.agentGetConversation(sessionId, teamId, { messages: 'omit', runtimeState: 'omit' }),
          signal,
        ).catch(() => {})
      break
    }
    if (next === cursor || signal.aborted) break
    cursor = next
  }

  return conversations
}

export const inboxListingQuery = (teamId: string) =>
  queryOptions({
    queryKey: queryKeys.inbox(teamId),
    queryFn: ({ signal }) => listPending(teamId, signal),
    staleTime: 0,
  })

// The moments a question may have been asked, answered or dismissed reload the listing shown.
const isListing = (query: { queryKey: readonly unknown[] }) =>
  query.queryKey[0] === 'team' && query.queryKey[2] === 'inbox'

/** Joins a listing already running, so a burst never cancels every read (see readAgain). */
export function reloadListings(client = queryClient) {
  void readAgain(client, { predicate: isListing })
}

onInputRequestsRefresh(() => reloadListings())
