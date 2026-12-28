import { useQuery } from '@tanstack/react-query'

import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { useServerOffer } from '../server-offer'

import { botToolsText } from './texts'
import { useSettingChange } from './use-setting-change'

import type { BotTools } from './client'

const BOT_TOOLS = 'mexerica-bot-tools'

const botToolsKey = (teamId: string, bot: string) =>
  [...queryKeys.team(teamId), BOT_TOOLS, bot] as const

/** Null (no card) until the server announces the bot tools. */
export const useBotToolsOffer = (enabled: boolean) =>
  useServerOffer('mexerica-bot-tools-offer', () => window.api.mexericaBotToolsOffer(), enabled) ??
  null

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
export const useBotToolsChange = (teamId: string, bot: string) =>
  useSettingChange(
    botToolsKey(teamId, bot),
    (tools: BotTools) => window.api.mexericaSaveBotTools(bot, tools),
    botToolsText,
  )

/** After the person's own transcription key changes, every bot's switches read it again. */
export function refreshBotTranscriptions() {
  return queryClient.invalidateQueries({
    predicate: ({ queryKey }) =>
      queryKey.includes(BOT_TOOLS) ||
      (queryKey.includes('mexerica-whatsapp') && queryKey.at(-1) === 'transcription'),
  })
}
