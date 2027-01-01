// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The backend's push of which conversations changed (#3523): a Bot chat on screen reads
// again as soon as it changes, instead of on a 4 s poll.
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useSyncExternalStore } from 'react'

import { queryKeys } from '../../lib/query/keys.ts'
import { readAgain } from '../../lib/query/readAgain.ts'
import { chatChanged } from '../../mexerica/chat-relist/chatPace.ts'
import { followPace, leavePace, wakeList } from '../../mexerica/chat-relist/listPace.ts'
import { readNews } from '../../mexerica/chat-relist/readNews.ts'
import { relistRow } from '../../mexerica/chat-relist/relistChat.ts'

import type { QueryClient, QueryFilters, QueryKey } from '@tanstack/react-query'

type Change = {
  teamId: string
  sessionId: string | null
  connected?: boolean
  groupPhotoChanged?: boolean
  runtimeMoved?: boolean
  listedRow?: 'changed' | 'restored' | 'activity'
}

// Teams whose push stream is up. Any other team's chats poll: before the first connect, while
// it is down (an error, a proxy that blocks it), or on a backend without it (#3914).
const connected = new Set<string>()
/** Teams whose stream went down: an Agent moved until it is back was not heard. */
const dropped = new Set<string>()

/** Whether a team's chats hear of their changes now, so they need no poll. */
export const pushed = (teamId: string) => connected.has(teamId)

const watchers = new Set<() => void>()
const watch = (changed: () => void) => {
  watchers.add(changed)

  return () => watchers.delete(changed)
}

/** `pushed`, re-rendering when it changes. */
export const usePushed = (teamId: string) => useSyncExternalStore(watch, () => pushed(teamId))

/** A chat known to be behind is read whole, without asking first whether it changed (loadChannel). */
export const markBehind = (client: QueryClient, queryKey: QueryKey) =>
  client.setQueryData<{ revision: string }>(queryKey, (last) => last && { ...last, revision: '' })

/** The lists, and what waits on the viewer beside them, which rests as they do (sidePollMs). */
function readLists(client: QueryClient, teamId: string) {
  for (const queryKey of [
    queryKeys.agentSessions(teamId),
    queryKeys.inbox(teamId),
    queryKeys.channelMentions(teamId),
  ])
    void readNews(client, queryKey)
}

type Cached = { agents?: { sessionId: string }[] } | undefined

/**
 * One change: that chat reads again, and so does every chat that has it as a member, which shows
 * its name and face (renaming a Bot renames its chat). The stream coming up or going down reads
 * every chat of the team again, which also starts or stops its poll.
 */
export function applyChange(
  client: QueryClient,
  { teamId, sessionId, connected: up, groupPhotoChanged, runtimeMoved, listedRow }: Change,
) {
  const back = up === true && dropped.delete(teamId)
  const moved = runtimeMoved || back

  if (up !== undefined) {
    // Told again what it already knows (every view that asks to follow hears it): nothing to read.
    if (up === connected.has(teamId)) return
    if (up) {
      connected.add(teamId)
      followPace(teamId)
    } else {
      connected.delete(teamId)
      dropped.add(teamId)
      leavePace(teamId)
      // Its next read may be half a minute away, and what changes until then is not heard.
      readLists(client, teamId)
    }
    for (const changed of watchers) changed()
  }
  chatChanged(sessionId)
  if (sessionId && wakeList(teamId)) readLists(client, teamId)
  // Older rows beyond the first page also need to catch up after a photo change or a move.
  if (groupPhotoChanged || moved)
    void client.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
  if (moved) {
    void client.invalidateQueries({
      queryKey: ['user', 'engine-move', teamId, ...(sessionId ? [sessionId] : [])],
    })
    window.dispatchEvent(new Event('nuphos:conversation-runtime-moved'))
  }
  if (sessionId && listedRow) void relistRow(client, teamId, sessionId, listedRow)
  // Only a list shows it: an open chat was told of the message itself.
  if (listedRow === 'activity') return

  const shown: QueryFilters = {
    queryKey: [...queryKeys.team(teamId), 'channel'],
    predicate: ({ queryKey, state }) =>
      sessionId === null ||
      queryKey.at(-1) === sessionId ||
      (state.data as Cached)?.agents?.some((agent) => agent.sessionId === sessionId) === true,
  }

  // The connection came or went: a read under way may be on the one that died, so it is replaced.
  if (sessionId === null) void client.invalidateQueries(shown)
  else {
    markBehind(client, queryKeys.channel(teamId, sessionId))
    void readAgain(client, shown, (queryKey) => markBehind(client, queryKey))
  }
  // The objects posts name that live in that conversation, or are it (#6602).
  void client.invalidateQueries({
    queryKey: queryKeys.entityRefs(teamId),
    predicate: ({ queryKey, state }) =>
      sessionId === null ||
      queryKey.at(-1) === sessionId ||
      (state.data as { target?: { sessionId?: string } } | undefined)?.target?.sessionId ===
        sessionId,
  })
}

let listening = false

/** Follows a team's changes for as long as the app runs; any number of panes may ask. */
export function useAgentChanges(teamId: string) {
  const client = useQueryClient()

  useEffect(() => {
    if (!listening) {
      listening = true
      window.api.onAgentChanges((change) => applyChange(client, change))
    }
    void window.api.agentFollowChanges(teamId)
  }, [client, teamId])
}
