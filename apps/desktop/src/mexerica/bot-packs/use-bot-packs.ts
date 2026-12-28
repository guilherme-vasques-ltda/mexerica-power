import { useIsMutating, useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { useSettingChange } from '../bot-tools/use-setting-change'

import { readBotPacks, readBotPacksOffer, saveBotPacks } from './client'
import { botPacksText } from './texts'

import type { WhatsappRequest } from '../whatsapp/client'
import type { BotPackList, PacksView } from './client'

/** The server's answer, or an error carrying its status (an older server is a 404). */
const request: WhatsappRequest = async (method, path, body) => {
  const answer = await window.api.mexericaBotPacksRequest(method, path, body)

  if (!answer.ok) throw Object.assign(new Error('Request failed'), { status: answer.status })

  return answer.body
}

const packsKey = (teamId: string, bot: string) =>
  [...queryKeys.team(teamId), 'mexerica-bot-packs', bot] as const

/** Distinguish an unavailable feature from a failed capability check. */
export function useBotPacksOffer(enabled: boolean) {
  const user = useCurrentUser()

  return useQuery(
    {
      queryKey: ['user', user?.id, 'mexerica-bot-packs-offer'],
      queryFn: () => readBotPacksOffer(request),
      enabled: enabled && Boolean(user?.id),
      retry: false,
      staleTime: 300_000,
      refetchInterval: 300_000,
    },
    queryClient,
  )
}

/** The list is read again whenever the section opens, so a revoked pack leaves it at once. */
export function useBotPacks(teamId: string, bot: string, enabled: boolean) {
  const key = packsKey(teamId, bot)
  const saving = useIsMutating({ mutationKey: key }, queryClient) > 0
  const read = useQuery(
    {
      queryKey: key,
      refetchOnMount: !saving,
      queryFn: () => readBotPacks(request, bot),
      enabled,
      retry: false,
      staleTime: 0,
    },
    queryClient,
  )

  return { ...read, saving }
}

export const useBotPacksChange = (teamId: string, bot: string, view: PacksView) =>
  useSettingChange(
    packsKey(teamId, bot),
    (packs: BotPackList) => saveBotPacks(request, bot, packs, view),
    botPacksText,
  )
