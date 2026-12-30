import { queryOptions, useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'

import { isNetworkError } from '../../api/errors.ts'

import type { KeptMessage } from '../../../shared/mexerica/kept-chats.ts'

/** The last messages of a chat as this computer kept them; null when it kept none. */
export const readKeptChat = async (
  teamId: string | undefined,
  sessionId: string,
): Promise<KeptMessage[] | null> =>
  teamId && typeof window !== 'undefined'
    ? ((await window.api.mexericaKeptChat?.(teamId, sessionId).catch(() => null)) ?? null)
    : null

/** The Chats kept from the last listing. Read once: the server's own list takes their place. */
export const keptChatsQuery = (teamId: string) =>
  queryOptions({
    queryKey: ['mexerica', 'kept-chats', teamId],
    queryFn: () => window.api.mexericaKeptChats?.(teamId).catch(() => []) ?? [],
    staleTime: Infinity,
    networkMode: 'always',
  })

/** What to show of a Bot's chat until it loads; once it did, it counts as opened. */
export function useKeptChat(
  teamId: string,
  sessionId: string,
  { loaded, error, visible }: { loaded: boolean; error: unknown; visible: boolean },
) {
  const { data } = useQuery({
    queryKey: ['mexerica', 'kept-chat', teamId, sessionId],
    queryFn: () => readKeptChat(teamId, sessionId),
    enabled: !loaded,
    gcTime: 0,
    networkMode: 'always',
  })

  useEffect(() => {
    if (loaded && visible) window.api.mexericaChatOpened?.(teamId, sessionId)
  }, [teamId, sessionId, loaded, visible])

  // Only while the server says nothing: its refusal is an answer too.
  return loaded || (error && !isNetworkError(error)) ? null : data
}
