import { useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { parseCostSummary, parseVoiceCost } from './cost'
import { voiceKey } from './use-voice'

import type { VoiceCost } from './cost'

const costKey = (userId: string) => [...voiceKey(userId), 'cost'] as const

/** The person's month on their own keys, asked only where the server offers it; null on a failed read. */
export function useVoiceCost(userId: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: costKey(userId),
      queryFn: () =>
        window.api
          .mexericaVoiceCost()
          .then(parseVoiceCost)
          .catch(() => null),
      enabled: enabled && Boolean(userId),
      staleTime: 60 * 1000,
    },
    queryClient,
  ).data
}

export function useSaveCostCap(userId: string) {
  return useMutation(
    {
      mutationFn: async (cap: number | null) => {
        const cost = parseVoiceCost(await window.api.mexericaVoiceCost({ cap }))

        if (!cost) throw new Error('voice cost answer')

        return cost
      },
      networkMode: 'always',
      onError: (err) => toast.apiError(t('Could not change the monthly cap'), err),
      onSuccess: (cost) => queryClient.setQueryData<VoiceCost | null>(costKey(userId), cost),
    },
    queryClient,
  )
}

/** One Bot's month, for its maker only; null for anyone else's Bot or a failed read. */
export function useBotCost(userId: string, botId: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: [...costKey(userId), 'bot', botId],
      queryFn: () =>
        window.api
          .mexericaVoiceCost({ botId })
          .then(parseCostSummary)
          .catch(() => null),
      enabled: enabled && Boolean(userId && botId),
      staleTime: 60 * 1000,
    },
    queryClient,
  ).data
}
