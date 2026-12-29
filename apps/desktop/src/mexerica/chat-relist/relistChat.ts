import { api } from '../../api.ts'
import { publishRuntimeStates } from '../../lib/agentRuntimeStates.ts'
import { queryKeys } from '../../lib/query/keys.ts'
import { readAgain } from '../../lib/query/readAgain.ts'
import { PAGE_ROWS } from '../conversation-lifecycle/sharedListing.ts'

import { readNews } from './readNews.ts'

import type { AgentConversation } from '../../api/agent-types.ts'
import type { QueryClient } from '@tanstack/react-query'

// A row changed elsewhere without new activity (archived, renamed, settled) shows only in a full
// list. The server's push asks for one (relistRow); for what the push missed, or a server without
// it, so does a chat opened this long after the last one.
const EVERY_PAGE_MS = 5 * 60_000
const started = Date.now()
const everyPageAt = new Map<string, number>()

const placeOf = (client: QueryClient, teamId: string, sessionId: string) =>
  (client.getQueryData<AgentConversation[]>(queryKeys.agentSessions(teamId)) ?? []).findIndex(
    (row) => row.sessionId === sessionId,
  )

/**
 * Reads every page again when a row the poll cannot reach changed on another device: one listed
 * past the first page, one restored that is not listed, or any while the first listing still
 * pages, since it may have read that row before the change. A burst reads once, then once more.
 * New activity brings its row to the first pages, so those are read, now instead of on the poll.
 */
export async function relistRow(
  client: QueryClient,
  teamId: string,
  sessionId: string,
  change: 'changed' | 'restored' | 'activity',
) {
  if (change === 'activity') return readNews(client, queryKeys.agentSessions(teamId))
  const place = placeOf(client, teamId, sessionId)
  const paging = !client.getQueryData(queryKeys.agentSessions(teamId))

  if (place >= PAGE_ROWS || (place < 0 && (change === 'restored' || paging))) {
    everyPageAt.set(teamId, Date.now())
    await readAgain(client, { queryKey: queryKeys.agentSessions(teamId) })
  }
}

/**
 * Lists the team's Chats again after one of them opened or ended its turn, from the first pages
 * as the poll does. Marking the list invalidated instead reads every page, one after the other.
 */
export async function relistChat(client: QueryClient, teamId: string, sessionId: string) {
  const queryKey = queryKeys.agentSessions(teamId)
  const everyPage = () => {
    everyPageAt.set(teamId, Date.now())

    return client.invalidateQueries({ queryKey })
  }
  const place = () => placeOf(client, teamId, sessionId)

  if (Date.now() - (everyPageAt.get(teamId) ?? started) >= EVERY_PAGE_MS) return everyPage()
  // Only past this place can the row be on a page that is not read again.
  if (place() >= PAGE_ROWS) {
    const read = await readRow(teamId, sessionId)

    if (!read) return everyPage()
    for (const query of client.getQueryCache().findAll({ queryKey })) {
      const rows = query.state.data

      // Not setQueryData, which would take a pending full list for done.
      if (Array.isArray(rows))
        query.setState({
          data: (rows as AgentConversation[]).map((row) =>
            row.sessionId === sessionId ? { ...row, ...read } : row,
          ),
        })
    }
  }
  // A list no screen shows is read in full when one does, as after any change.
  void client.invalidateQueries({ queryKey, type: 'inactive', refetchType: 'none' })
  await client.refetchQueries({ queryKey, type: 'active' })
  // Not among the newest and never listed, such as an old chat just shared.
  if (place() < 0) await everyPage()
}

/** What opening a chat or ending its turn changes in its row; undefined when it left the list. */
async function readRow(teamId: string, sessionId: string) {
  const detail = await api
    .agentGetConversation(sessionId, teamId, { tail: 1, messages: 'omit', runtimeState: 'omit' })
    .catch(() => undefined)

  if (!detail || detail.archivedAt) return undefined
  if (detail.runtimeState) publishRuntimeStates([[sessionId, detail.runtimeState]])

  return {
    title: detail.title,
    activeRun: detail.activeRun,
    lastActiveAt: detail.lastActiveAt,
    activitySeq: detail.activitySeq,
    readSeq: detail.readSeq,
    readMarkVersion: detail.readMarkVersion,
    unreadFromMessageId: detail.unreadFromMessageId,
    canMarkUnread: detail.canMarkUnread,
  }
}
