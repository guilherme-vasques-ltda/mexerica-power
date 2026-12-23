import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'

import { useCurrentUser } from '../../hooks/useCurrentUser'

import { NO_TURN_PAUSE_CAPABILITIES, offersTurnPause } from '../../../shared/mexerica/turn-pause'

import type {
  AwayBot,
  ChatTurnPause,
  TurnPause,
  TurnPauseCapabilities,
} from '../../../shared/mexerica/turn-pause'

const CAPABILITIES_MS = 5 * 60 * 1000
const PAUSE_REREAD_MS = 60 * 1000
/** No live frame of the Bot's turn reaches its chat, so the chat asks. */
const CHAT_REREAD_MS = 12 * 1000

export function turnPauseCapabilitiesQuery(userId: string | undefined) {
  return queryOptions({
    queryKey: ['user', userId, 'mexerica-turn-pause-capabilities'] as const,
    queryFn: () => window.api.mexericaTurnPauseCapabilities(),
    staleTime: CAPABILITIES_MS,
    refetchInterval: CAPABILITIES_MS,
    retry: false,
    enabled: Boolean(userId),
  })
}

/** What the signed-in server announces for a paused turn; all off until it says otherwise. */
export function useTurnPauseCapabilities(): TurnPauseCapabilities {
  const user = useCurrentUser()

  return useQuery(turnPauseCapabilitiesQuery(user?.id)).data ?? NO_TURN_PAUSE_CAPABILITIES
}

export const turnPauseKey = (
  userId: string | undefined,
  sessionId: string | undefined,
  livePauseId: string | undefined,
) => ['user', userId, 'mexerica-turn-pause', sessionId, livePauseId ?? null] as const

/**
 * The open pause of a conversation, always read from the server: a reload, another window and the
 * live frame all land on the same answer. The live frame only says when to read again.
 */
export function useTurnPause(
  sessionId: string | undefined,
  teamId: string | undefined,
  livePauseId: string | undefined,
): { pause: TurnPause | null; capabilities: TurnPauseCapabilities; key: readonly unknown[] } {
  const user = useCurrentUser()
  const capabilities = useTurnPauseCapabilities()
  const key = turnPauseKey(user?.id, sessionId, livePauseId)
  const pause = useQuery({
    queryKey: key,
    queryFn: () => window.api.mexericaTurnPause(sessionId ?? '', teamId),
    enabled: Boolean(sessionId) && offersTurnPause(capabilities),
    staleTime: 0,
    // Someone else may decide it, and one whose answer never took effect opens again.
    refetchInterval: PAUSE_REREAD_MS,
    retry: false,
  })

  return { pause: pause.data ?? null, capabilities, key }
}

const NO_PAUSES: (ChatTurnPause | AwayBot)[] = []

/**
 * The open pauses of a Bot's chat or a group, always read from the server. `revision` changes when
 * the chat does or the Bot stops working: when to read again without waiting for the next look.
 */
export function useChatTurnPauses(
  chatId: string,
  teamId: string,
  options: { visible: boolean; revision: string },
): {
  pauses: (ChatTurnPause | AwayBot)[]
  capabilities: TurnPauseCapabilities
  key: readonly unknown[]
  settled: (pauseId: string) => void
} {
  const client = useQueryClient()
  const user = useCurrentUser()
  const capabilities = useTurnPauseCapabilities()
  const key = ['user', user?.id, 'mexerica-chat-turn-pauses', teamId, chatId] as const
  const { data, refetch } = useQuery({
    queryKey: key,
    queryFn: () => window.api.mexericaChatTurnPauses(chatId, teamId),
    enabled: options.visible && capabilities.chats && offersTurnPause(capabilities),
    staleTime: 0,
    refetchInterval: CHAT_REREAD_MS,
    retry: false,
  })
  const reads = data !== undefined

  useEffect(() => {
    if (reads) void refetch()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a change of the chat reads again
  }, [options.revision])

  return {
    pauses: data ?? NO_PAUSES,
    capabilities,
    key,
    settled: (pauseId) => {
      client.setQueryData<(ChatTurnPause | AwayBot)[]>(key, (last) =>
        last?.filter(({ id }) => id !== pauseId),
      )
      void client.invalidateQueries({ queryKey: key, exact: true })
    },
  }
}
