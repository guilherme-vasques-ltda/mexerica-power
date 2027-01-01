import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'

import { isConversationUnavailable } from '../../api/errors.ts'
import { keptTeamIds } from '../opening/kept.ts'

import type { KeptMessage } from '../../../shared/mexerica/kept-chats.ts'

/** The last messages of a chat as this computer kept them; null when it kept none. */
export const readKeptChat = async (
  teamId: string | undefined,
  sessionId: string,
): Promise<KeptMessage[] | null> =>
  teamId && typeof window !== 'undefined'
    ? ((await window.api.mexericaKeptChat?.(teamId, sessionId).catch(() => null)) ?? null)
    : null

const READ_WITHIN_MS = 3_000

/** Whether the team the app opens on has Chats kept to read without the server. */
export async function keepsChats(): Promise<boolean> {
  const [teamId] = keptTeamIds()

  if (!teamId) return false
  const rows = await Promise.race([
    window.api.mexericaKeptChats?.(teamId).catch(() => []),
    new Promise<[]>((resolve) => setTimeout(() => resolve([]), READ_WITHIN_MS)),
  ])

  return Boolean(rows?.length)
}

/** The Chats kept from the last listing. Read once: the server's own list takes their place. */
export const keptChatsQuery = (teamId: string) =>
  queryOptions({
    queryKey: ['mexerica', 'kept-chats', teamId],
    queryFn: () => window.api.mexericaKeptChats?.(teamId).catch(() => []) ?? [],
    staleTime: Infinity,
    networkMode: 'always',
  })

const keptChatKey = (teamId: string, sessionId: string) => [
  'mexerica',
  'kept-chat',
  teamId,
  sessionId,
]

/** What to show of a Bot's chat until it loads; once it did, it counts as opened. */
export function useKeptChat(
  teamId: string,
  sessionId: string,
  { loaded, error, visible }: { loaded: boolean; error: unknown; visible: boolean },
) {
  const client = useQueryClient()
  const refused = Boolean(error) && isConversationUnavailable(error)
  const { data } = useQuery({
    queryKey: keptChatKey(teamId, sessionId),
    queryFn: () => readKeptChat(teamId, sessionId),
    enabled: !loaded,
    gcTime: 0,
    networkMode: 'always',
  })

  // Asking again clears the error, so the copy itself has to go.
  useEffect(() => {
    if (refused) client.setQueryData(keptChatKey(teamId, sessionId), null)
  }, [client, teamId, sessionId, refused])

  useEffect(() => {
    if (loaded && visible) window.api.mexericaChatOpened?.(teamId, sessionId)
  }, [teamId, sessionId, loaded, visible])

  return loaded || refused ? null : data
}
