import { queryOptions, useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { NO_REACTION_CAPABILITIES } from './contract'

import type { BotReactionsPreference, ReactionCapabilities } from './contract'

const CAPABILITIES_MS = 5 * 60 * 1000

export function reactionCapabilitiesQuery(userId: string | undefined) {
  return queryOptions({
    queryKey: ['user', userId, 'mexerica-reaction-capabilities'] as const,
    queryFn: () => window.api.mexericaReactionCapabilities(),
    staleTime: CAPABILITIES_MS,
    refetchInterval: CAPABILITIES_MS,
    retry: false,
    enabled: Boolean(userId),
  })
}

/** What the signed-in server announces for reactions; all off until it says otherwise. */
export function useReactionCapabilities(): ReactionCapabilities {
  const user = useCurrentUser()

  return useQuery(reactionCapabilitiesQuery(user?.id), queryClient).data ?? NO_REACTION_CAPABILITIES
}

/** Whether people can react here: only on a server that announces reactions. */
export function useReactionsOn(): boolean {
  return useReactionCapabilities().reactions
}

const preferenceKey = (userId: string) => ['user', userId, 'mexerica-bot-reactions'] as const

export function useBotReactionsPreference(userId: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: preferenceKey(userId),
      queryFn: () => window.api.mexericaBotReactions(),
      enabled,
    },
    queryClient,
  )
}

export function useSetBotReactions(userId: string) {
  return useMutation(
    {
      mutationFn: (on: boolean) => window.api.mexericaSetBotReactions(on),
      networkMode: 'always',
      onMutate: (on) => {
        const before = queryClient.getQueryData<BotReactionsPreference>(preferenceKey(userId))

        queryClient.setQueryData<BotReactionsPreference>(preferenceKey(userId), {
          botReactions: on,
        })

        return { before }
      },
      onError: (error, _on, context) => {
        queryClient.setQueryData(preferenceKey(userId), context?.before)
        toast.apiError(t('Could not save this setting'), error)
      },
      onSuccess: (saved) => queryClient.setQueryData(preferenceKey(userId), saved),
    },
    queryClient,
  )
}
