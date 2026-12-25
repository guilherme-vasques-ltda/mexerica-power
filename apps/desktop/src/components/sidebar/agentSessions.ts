// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { hashKey, queryOptions, useQuery } from '@tanstack/react-query'

import { api } from '../../api.ts'
import { queryKeys } from '../../lib/query/keys.ts'

import { loadSidebarChats } from './load-sidebar-chats.ts'
import { AGENT_SESSIONS_POLL_MS } from './state.ts'

import type { AgentConversation } from '../../api/agent-types.ts'
import type { ConversationLifecycleFilter } from '../../mexerica/conversation-lifecycle/contract.ts'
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
      const listed = state?.isInvalidated ? undefined : state?.data
      const load = (filter?: ConversationLifecycleFilter) =>
        // A cancelled listing (an archive, Undo or rename replaced it) stops paging.
        loadSidebarChats(
          (options) =>
            api.agentListConversations(
              teamId,
              filter
                ? { ...options, lifecycle: filter, ...(taskCompletion && { taskCompletion }) }
                : options,
            ),
          () => !signal.aborted,
          listed,
        )
      let rows: Rows | null

      try {
        rows = await load(lifecycle)
      } catch (err) {
        if (!lifecycle) throw err
        // A server without the lifecycle filter ignores it; one that refuses it still lists.
        rows = await load()
      }

      return (rows ?? []).filter((row) => !row.archivedAt)
    },
  })
}

/** {@link agentSessionsQuery}, polled; undefined until listed once. */
export function useAgentSessions(
  teamId: string,
  lifecycle?: ConversationLifecycleFilter,
  taskCompletion?: boolean,
) {
  return useQuery({
    ...agentSessionsQuery(teamId, lifecycle, taskCompletion),
    refetchInterval: AGENT_SESSIONS_POLL_MS,
  })
}

/** Changes the listed rows now, then lists again. A listing already running may predate the
 *  change, so it is dropped first: only one asked for after the change can replace these rows. */
async function relist(client: QueryClient, teamId: string, change: (rows: Rows) => Rows) {
  const queryKey = queryKeys.agentSessions(teamId)

  await client.cancelQueries({ queryKey })
  client.setQueriesData<Rows>({ queryKey }, (rows) => rows && change(rows))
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
