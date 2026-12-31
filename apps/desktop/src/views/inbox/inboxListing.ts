// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { queryOptions, replaceEqualDeep } from '@tanstack/react-query'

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
// On the array the cache keeps. The query's own array is not that one once sharing runs.
const truncated = new WeakMap<readonly AgentConversation[], true>()

/** True when the listing stopped before the last page, so it is not every waiting conversation. */
export function inboxListingTruncated(rows: readonly AgentConversation[] | undefined): boolean {
  return rows ? truncated.has(rows) : false
}

/** Every page of the team's readable conversations with an open question. */
async function listPending(teamId: string, signal: AbortSignal): Promise<AgentConversation[]> {
  const conversations: AgentConversation[] = []
  const kept = keptSnapshot()
  let cursor: string | undefined
  let stoppedEarly = false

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
      stoppedEarly = listed.hasMore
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
    if (next === cursor || signal.aborted) {
      stoppedEarly = true
      break
    }
    cursor = next
    stoppedEarly = true
  }

  if (stoppedEarly) truncated.set(conversations, true)

  return conversations
}

/**
 * The default share, plus the incomplete mark on the array the cache keeps.
 * Same rows and the same completeness stay one reference. A completeness
 * change copies, or the screen would keep the previous label.
 */
function shareListing(oldData: unknown, newData: unknown) {
  const shared = replaceEqualDeep(oldData, newData)

  if (!Array.isArray(newData) || !Array.isArray(shared)) return shared
  const incomplete = truncated.has(newData)

  if (incomplete === truncated.has(shared)) return shared
  const next = shared === oldData ? shared.slice() : shared

  if (incomplete) truncated.set(next, true)
  else truncated.delete(next)

  return next
}

export const inboxListingQuery = (teamId: string) =>
  queryOptions({
    queryKey: queryKeys.inbox(teamId),
    queryFn: ({ signal }) => listPending(teamId, signal),
    structuralSharing: shareListing,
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
