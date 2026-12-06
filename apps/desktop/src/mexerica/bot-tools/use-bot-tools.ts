import { useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { botToolsText } from './texts'

import type { BotTools } from './client'

const OFFER_MS = 5 * 60 * 1000
const BOT_TOOLS = 'mexerica-bot-tools'

const botToolsKey = (teamId: string, bot: string) =>
  [...queryKeys.team(teamId), BOT_TOOLS, bot] as const

/** Null (no card) until the server announces the bot tools. */
export function useBotToolsOffer(enabled: boolean) {
  const user = useCurrentUser()

  return (
    useQuery(
      {
        queryKey: ['user', user?.id, 'mexerica-bot-tools-offer'] as const,
        queryFn: () => window.api.mexericaBotToolsOffer(),
        staleTime: OFFER_MS,
        refetchInterval: OFFER_MS,
        retry: false,
        enabled: enabled && Boolean(user?.id),
      },
      queryClient,
    ).data ?? null
  )
}

export function useBotTools(teamId: string, bot: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: botToolsKey(teamId, bot),
      queryFn: () => window.api.mexericaBotTools(bot),
      enabled,
      retry: false,
    },
    queryClient,
  )
}

/** Shows the change at once; a refused one puts the switches back and says why. */
export function useBotToolsChange(teamId: string, bot: string) {
  const queryKey = botToolsKey(teamId, bot)

  return useMutation(
    {
      mutationFn: (tools: BotTools) => window.api.mexericaSaveBotTools(bot, tools),
      onMutate: async (tools) => {
        await queryClient.cancelQueries({ queryKey })
        const before = queryClient.getQueryData<BotTools | null>(queryKey)

        queryClient.setQueryData(queryKey, tools)

        return { before }
      },
      onError: (err, _tools, context) => {
        queryClient.setQueryData(queryKey, context?.before)
        toast.apiError(botToolsText.changeFailed(), err, {
          fallback: botToolsText.unknownFailure(),
        })
      },
      onSuccess: (tools) => queryClient.setQueryData(queryKey, tools),
    },
    queryClient,
  )
}

/** After the person's own transcription key changes, every bot's switches read it again. */
export function refreshBotTranscriptions() {
  return queryClient.invalidateQueries({
    predicate: ({ queryKey }) =>
      queryKey.includes(BOT_TOOLS) ||
      (queryKey.includes('mexerica-whatsapp') && queryKey.at(-1) === 'transcription'),
  })
}
