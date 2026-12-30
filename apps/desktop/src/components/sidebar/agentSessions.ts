// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { hashKey, queryOptions, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'

import { api } from '../../api.ts'
import { queryKeys } from '../../lib/query/keys.ts'
import { listPollMs } from '../../mexerica/chat-relist/listPace.ts'
import { newestChatsQuery } from '../../mexerica/conversation-lifecycle/newestChats.ts'
import { readConversationLifecycleEnabled } from '../../mexerica/conversation-lifecycle/preference.ts'
import { withLifecycle } from '../../mexerica/conversation-lifecycle/sharedListing.ts'

import { loadSidebarChats } from './load-sidebar-chats.ts'

import type { AgentConversation } from '../../api/agent-types.ts'
import type {
  ConversationLifecycle,
  ConversationLifecycleFilter,
} from '../../mexerica/conversation-lifecycle/contract.ts'
import type { SharedListing } from '../../mexerica/conversation-lifecycle/sharedListing.ts'
import type { QueryClient, QueryKey } from '@tanstack/react-query'

type Rows = AgentConversation[]

const TASK_COMPLETION = 'task-completion'

/** Whether two keys list the same Chats: same team and filter, with or without automatic completion. */
const sameChats = (a: QueryKey, b: QueryKey) => {
  const [first, second] = [a, b].map((key) =>
    hashKey(key.filter((part) => part !== TASK_COMPLETION)),
  )

  return first === second
}

const listed = (rows: Rows) => rows.filter((row) => !row.archivedAt)

/** The team's Chats, newest activity first; an optional lifecycle filter is asked of the server. */
export const agentSessionsQuery = (
  teamId: string,
  lifecycle?: ConversationLifecycleFilter,
  taskCompletion = false,
) => {
  const listKey = lifecycle
    ? [
        ...queryKeys.agentSessions(teamId),
        'lifecycle',
        lifecycle,
        ...(taskCompletion ? [TASK_COMPLETION] : []),
      ]
    : queryKeys.agentSessions(teamId)

  return queryOptions({
    queryKey: listKey,
    // The server may announce automatic completion after the rows load: they stay while the same
    // list loads again, but never another team's or another filter's.
    placeholderData: (rows: Rows | undefined, previous) =>
      previous && sameChats(previous.queryKey, listKey) ? rows : undefined,
    queryFn: async ({ client, queryKey, signal }) => {
      // The poll reads first pages only; a first listing or an invalidated one reads them all.
      const state = client.getQueryState<Rows>(queryKey)
      const known = state?.isInvalidated ? undefined : state?.data
      const load = (filter?: ConversationLifecycleFilter) =>
        // A cancelled listing (an archive, Undo or rename replaced it) stops paging.
        loadSidebarChats(
          (page) => {
            const options =
              page.scope === 'mine' &&
              !page.kind &&
              !page.cursor &&
              typeof document !== 'undefined' &&
              document.visibilityState === 'visible' &&
              document.hasFocus()
                ? { ...page, desktopFocused: true }
                : page

            return api.agentListConversations(
              teamId,
              filter
                ? { ...options, lifecycle: filter, ...(taskCompletion && { taskCompletion }) }
                : // The sidebar's filtered list is taken from this one (sharedListing).
                  {
                    ...options,
                    ...(readConversationLifecycleEnabled() && { listedLifecycle: true }),
                  },
            )
          },
          () => !signal.aborted,
          known,
          lifecycle || state?.data
            ? undefined
            : (rows) => client.setQueryData(newestChatsQuery(teamId).queryKey, listed(rows)),
        )
      let rows: Rows | null

      try {
        rows = await load(lifecycle)
      } catch (err) {
        if (!lifecycle) throw err
        // A server without the lifecycle filter ignores it; one that refuses it still lists.
        rows = await load()
      }

      return listed(rows ?? [])
    },
  })
}

/**
 * {@link agentSessionsQuery}, polled; undefined until listed once. Given the rows another list
 * `shared`, it holds those and asks for nothing itself while they are complete, nor while it has
 * to `wait` for them.
 */
export function useAgentSessions(
  teamId: string,
  lifecycle?: ConversationLifecycleFilter,
  taskCompletion?: boolean,
  shared?: SharedListing,
  wait = false,
) {
  const client = useQueryClient()
  const sharing = useRef(false)

  useEffect(() => {
    // The rows that end the sharing are taken too: they show until this list's own answer.
    // Never fresh, so that this list asks at once when it has to ask for itself again.
    if (shared && (shared.complete || sharing.current))
      client.setQueryData<Rows>(
        agentSessionsQuery(teamId, lifecycle, taskCompletion).queryKey,
        shared.rows,
        { updatedAt: 0 },
      )
    // The rows waited for are a full list too, so this one goes on from them.
    sharing.current = shared?.complete ?? wait
  }, [client, teamId, lifecycle, taskCompletion, shared, wait])

  return useQuery({
    ...agentSessionsQuery(teamId, lifecycle, taskCompletion),
    enabled: !shared?.complete && !wait,
    refetchInterval: ({ state }) => listPollMs(teamId, state.data),
  })
}

/** Changes the listed rows now, then lists again. A listing already running may predate the
 *  change, so it is dropped first: only one asked for after the change can replace these rows. */
async function relist(client: QueryClient, teamId: string, change: (rows: Rows) => Rows) {
  const queryKey = queryKeys.agentSessions(teamId)

  await client.cancelQueries({ queryKey })
  // Other queries under this key (the lifecycle probe) hold no rows.
  client.setQueriesData<Rows>({ queryKey }, (rows) =>
    Array.isArray(rows) ? change(rows) : undefined,
  )
  // Not awaited: the archive receipt and Undo follow the change, not the next listing.
  void client.invalidateQueries({ queryKey })
}

/** An archived chat leaves the list, and an older listing cannot bring it back. */
export const removeChat = (client: QueryClient, teamId: string, sessionId: string) =>
  relist(client, teamId, (rows) => rows.filter((row) => row.sessionId !== sessionId))

/** A chat put back by Undo lists again at once, in activity order. */
export const restoreChat = (client: QueryClient, teamId: string, restored: AgentConversation) =>
  relist(client, teamId, (rows) => {
    if (rows.some((row) => row.sessionId === restored.sessionId)) return rows
    const index = rows.findIndex((row) => row.lastActiveAt < restored.lastActiveAt)

    return rows.toSpliced(index === -1 ? rows.length : index, 0, restored)
  })

export const retitleChat = (
  client: QueryClient,
  teamId: string,
  sessionId: string,
  title: string,
) =>
  relist(client, teamId, (rows) =>
    rows.map((row) => (row.sessionId === sessionId ? { ...row, title } : row)),
  )

/** Done, snoozed or back in Active: the server's answer shows before the next listing. */
export const setChatLifecycle = (
  client: QueryClient,
  teamId: string,
  sessionId: string,
  lifecycle: ConversationLifecycle,
) =>
  relist(client, teamId, (rows) =>
    rows.map((row) => (row.sessionId === sessionId ? withLifecycle(row, lifecycle) : row)),
  )

/** A Bot's instructions its owner just saved show at once, before the next listing. */
export const setChatInstructions = (
  client: QueryClient,
  teamId: string,
  sessionId: string,
  instructions: string,
) =>
  relist(client, teamId, (rows) =>
    rows.map((row) => (row.sessionId === sessionId ? { ...row, instructions } : row)),
  )
