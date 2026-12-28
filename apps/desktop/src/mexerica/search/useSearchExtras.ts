import { useInboxMatches } from './inboxSearch'
import { filterShows } from './searchFilter'
import { useMessageSearch } from './useMessageSearch'

import type { SearchFilter } from './searchFilter'

const NONE: never[] = []

/** The Inbox's questions and the messages found: all of them to count, and the ones to list. */
export function useSearchExtras({
  teamId,
  query,
  ownerId,
  filter,
  sessions,
}: {
  teamId: string
  query: string
  ownerId?: string
  filter: SearchFilter
  sessions: boolean
}) {
  const foundInbox = useInboxMatches(teamId, query, sessions && !ownerId)
  const foundMessages = useMessageSearch({ teamId, query, ownerId, enabled: sessions })
  const listsMessages = filterShows(filter, 'messages')

  return {
    foundInbox,
    foundMessages,
    inbox: filterShows(filter, 'inbox') ? foundInbox : NONE,
    messages: {
      ...foundMessages,
      error: listsMessages && foundMessages.error,
      hits: listsMessages ? foundMessages.hits : NONE,
      unread: listsMessages ? foundMessages.unread : NONE,
      hasMore: listsMessages && foundMessages.hasMore,
      indexingPending: listsMessages && foundMessages.indexingPending,
      loading: listsMessages && foundMessages.loading,
    },
  }
}
