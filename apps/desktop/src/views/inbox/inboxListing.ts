// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { queryOptions } from '@tanstack/react-query'

import { api } from '../../api.ts'
import { onInputRequestsRefresh } from '../../lib/inputRequestRefresh.ts'
import { queryClient } from '../../lib/query/client.ts'
import { queryKeys } from '../../lib/query/keys.ts'
import { readAgain } from '../../lib/query/readAgain.ts'

import type { AgentConversation } from '../../api/agent-types'

// Bounded, as the other listings are: a cursor never repeats a page.
const MAX_PAGES = 10

/** Every page of the team's readable conversations with an open question. */
async function listPending(
  teamId: string,
  includeOnboarding: boolean,
): Promise<AgentConversation[]> {
  const conversations: AgentConversation[] = []
  let cursor: string | undefined

  for (let page = 0; page < MAX_PAGES; page++) {
    const listed = await api.agentListConversations(teamId, {
      scope: 'team',
      pendingDecision: true,
      includeOnboarding,
      archived: 'exclude',
      limit: 100,
      cursor,
    })

    conversations.push(...listed.conversations)
    const next = listed.nextCursor ?? undefined

    if (!next || next === cursor) break
    cursor = next
  }

  return conversations
}

export const inboxListingQuery = (teamId: string, includeOnboarding = false) =>
  queryOptions({
    queryKey: includeOnboarding
      ? [...queryKeys.inbox(teamId), 'onboarding']
      : queryKeys.inbox(teamId),
    queryFn: () => listPending(teamId, includeOnboarding),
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
