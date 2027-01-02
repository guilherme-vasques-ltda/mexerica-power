import { useQuery } from '@tanstack/react-query'

import { locale } from '../../i18n'
import { queryClient } from '../../lib/query/client'

export const proposalKey = (id: string) => ['mexerica', 'chat-settings', 'proposal', id]

export function useChatSettingsCapabilities() {
  return useQuery(
    {
      queryKey: ['mexerica', 'chat-settings', 'capabilities'],
      queryFn: () => window.api.mexericaChatSettingsCapabilities(),
      staleTime: 5 * 60 * 1000,
    },
    queryClient,
  ).data
}

export function useSettingProposal(id: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: proposalKey(id),
      queryFn: () => window.api.mexericaSettingProposal(id, locale),
      enabled,
    },
    queryClient,
  )
}
