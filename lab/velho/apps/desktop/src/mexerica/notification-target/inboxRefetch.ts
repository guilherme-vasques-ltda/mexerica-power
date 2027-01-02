// Original clean-room implementation for Mexerica (MEP-1572).
import { agentSessionsQuery } from '../../components/sidebar/agentSessions'
import { queryClient } from '../../lib/query/client'
import { inboxListingQuery } from '../../views/inbox/inboxListing'

/** How long the Inbox's listing may take to arrive before the click goes on without it. */
export const LISTING_WAIT_MS = 6000

/** How long that one more reading may take before the click is answered without it. */
export const REFETCH_CAP_MS = 4000

// A reading already under way started before the click: it is cancelled, and a new one begins.
const FRESH = { cancelRefetch: true }

/** The Inbox's listing and the chats its approvals come from, read once more. */
export function refetchInboxSources(teamId: string): Promise<unknown> {
  return Promise.allSettled([
    queryClient.refetchQueries(
      { queryKey: inboxListingQuery(teamId).queryKey, exact: true },
      FRESH,
    ),
    queryClient.refetchQueries(
      { queryKey: agentSessionsQuery(teamId).queryKey, exact: true },
      FRESH,
    ),
  ])
}
