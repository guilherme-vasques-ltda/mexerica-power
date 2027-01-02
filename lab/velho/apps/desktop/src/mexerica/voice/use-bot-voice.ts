import { useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { parseBotVoiceView, parseBotVoiceViews } from './bot-voice'
import { voiceKey } from './use-voice'

import type { BotVoice, BotVoiceView } from './bot-voice'

const botVoiceKey = (userId: string, teamId: string) =>
  [...voiceKey(userId), 'bots', teamId] as const

/**
 * One Bot's voice, asked only where the server offers it. A Bot that is not the person's own, or
 * a failed read, is null: its replies follow the account's choice.
 */
export function useBotVoice(userId: string, teamId: string, botId: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: [...botVoiceKey(userId, teamId), botId],
      queryFn: () =>
        window.api
          .mexericaBotVoice(teamId, botId)
          .then(parseBotVoiceView)
          .catch(() => null),
      enabled: enabled && Boolean(userId && teamId && botId),
      staleTime: 60 * 1000,
    },
    queryClient,
  )
}

/** The badges of the listed Bots, in one request. */
export function useBotVoices(userId: string, teamId: string, botIds: string[], enabled: boolean) {
  return useQuery(
    {
      queryKey: [...botVoiceKey(userId, teamId), 'list', botIds.join(',')],
      queryFn: async () => parseBotVoiceViews(await window.api.mexericaBotVoices(teamId, botIds)),
      enabled: enabled && botIds.length > 0,
      staleTime: 60 * 1000,
    },
    queryClient,
  ).data
}

export function useSaveBotVoice(userId: string, teamId: string, botId: string) {
  return useMutation(
    {
      mutationFn: async (voice: BotVoice) =>
        parseBotVoiceView(await window.api.mexericaSaveBotVoice(teamId, botId, voice)),
      networkMode: 'always',
      onError: (err) =>
        toast.apiError(t("Could not change the Bot's voice"), err, {
          fallback: t('Something went wrong'),
        }),
      onSuccess: (view) =>
        queryClient.setQueryData<BotVoiceView | null>(
          [...botVoiceKey(userId, teamId), botId],
          view,
        ),
      onSettled: () => queryClient.invalidateQueries({ queryKey: botVoiceKey(userId, teamId) }),
    },
    queryClient,
  )
}
