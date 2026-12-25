import { useQuery } from '@tanstack/react-query'

import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { useSettingChange } from '../bot-tools/use-setting-change'
import { useServerOffer } from '../server-offer'

import { readBotPacks, readBotPacksOffer, saveBotPacks } from './client'
import { botPacksText } from './texts'

import type { WhatsappRequest } from '../whatsapp/client'
import type { BotPackList } from './client'

/** The server's answer, or an error carrying its status (an older server is a 404). */
const request: WhatsappRequest = async (method, path, body) => {
  const answer = await window.api.mexericaBotPacksRequest(method, path, body)

  if (!answer.ok) throw Object.assign(new Error('Request failed'), { status: answer.status })

  return answer.body
}

const packsKey = (teamId: string, bot: string) =>
  [...queryKeys.team(teamId), 'mexerica-bot-packs', bot] as const

/** False (no section) until the server announces packs per Bot. */
export const useBotPacksOffer = (enabled: boolean) =>
  useServerOffer('mexerica-bot-packs-offer', () => readBotPacksOffer(request), enabled) ?? false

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

export const useBotPacksChange = (teamId: string, bot: string) =>
  useSettingChange(
    packsKey(teamId, bot),
    (packs: BotPackList) => saveBotPacks(request, bot, packs),
    botPacksText,
  )
