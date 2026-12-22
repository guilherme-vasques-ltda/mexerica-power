import { useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { readBotPacks, readBotPacksOffer, saveBotPacks } from './client'
import { botPacksText } from './texts'

import type { BotPackList } from './client'
import type { WhatsappRequest } from '../whatsapp/client'

const OFFER_MS = 5 * 60 * 1000

/** The server's answer, or an error carrying its status (an older server is a 404). */
const request: WhatsappRequest = async (method, path, body) => {
  const answer = await window.api.mexericaBotPacksRequest(method, path, body)

  if (!answer.ok) throw Object.assign(new Error('Request failed'), { status: answer.status })

  return answer.body
}

const packsKey = (teamId: string, bot: string) =>
  [...queryKeys.team(teamId), 'mexerica-bot-packs', bot] as const

/** False (no section) until the server announces packs per Bot. */
export function useBotPacksOffer(enabled: boolean) {
  const user = useCurrentUser()

  return (
    useQuery(
      {
        queryKey: ['user', user?.id, 'mexerica-bot-packs-offer'] as const,
        queryFn: () => readBotPacksOffer(request),
        staleTime: OFFER_MS,
        refetchInterval: OFFER_MS,
        retry: false,
        enabled: enabled && Boolean(user?.id),
      },
      queryClient,
    ).data ?? false
  )
}

/** The list is read again whenever the section opens, so a revoked pack leaves it at once. */
export function useBotPacks(teamId: string, bot: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: packsKey(teamId, bot),
      queryFn: () => readBotPacks(request, bot),
      enabled,
      retry: false,
      staleTime: 0,
    },
    queryClient,
  )
}

export function useBotPacksChange(teamId: string, bot: string) {
  const queryKey = packsKey(teamId, bot)

  return useMutation(
    {
      mutationFn: (packs: BotPackList) => saveBotPacks(request, bot, packs),
      onMutate: async (packs) => {
        await queryClient.cancelQueries({ queryKey })
        const before = queryClient.getQueryData<BotPackList | null>(queryKey)

        queryClient.setQueryData(queryKey, packs)

        return { before }
      },
      onError: (err, _packs, context) => {
        queryClient.setQueryData(queryKey, context?.before)
        toast.apiError(botPacksText.changeFailed(), err, {
          fallback: botPacksText.unknownFailure(),
        })
      },
      onSuccess: (packs) => queryClient.setQueryData(queryKey, packs),
    },
    queryClient,
  )
}
