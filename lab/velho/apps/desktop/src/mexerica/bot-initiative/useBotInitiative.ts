import { useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { computerZone } from '../berga/brief-model'

import type { InitiativeChange } from '../../../shared/mexerica/bot-initiative'

export const botInitiativeKey = (bot: string) => ['mexerica', 'bot-initiative', bot] as const

/** What the person chose for this Bot; an older server answers `supported: false`. */
export function useBotInitiative(bot: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: botInitiativeKey(bot),
      queryFn: () => window.api.mexericaBotInitiative({ type: 'read', botId: bot }),
      enabled,
      retry: false,
    },
    queryClient,
  )
}

export function useSetBotInitiative(bot: string) {
  return useMutation(
    {
      mutationFn: (change: Omit<InitiativeChange, 'timeZone'>) =>
        window.api.mexericaBotInitiative({
          type: 'set',
          botId: bot,
          change: { ...change, timeZone: computerZone() || 'UTC' },
        }),
      networkMode: 'always',
      onSuccess: (saved) => queryClient.setQueryData(botInitiativeKey(bot), saved),
      onError: (error) =>
        toast.apiError(t('Could not save the setting'), error, {
          safeDescription: () => t('Check your connection and try again.'),
        }),
    },
    queryClient,
  )
}

export function useTestBotInitiative(bot: string) {
  return useMutation(
    {
      mutationFn: () => window.api.mexericaBotInitiative({ type: 'test', botId: bot }),
      networkMode: 'always',
    },
    queryClient,
  )
}
