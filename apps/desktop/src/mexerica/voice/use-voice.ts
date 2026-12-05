import { useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import type { VoiceCapabilities, VoiceKey, VoiceProvider } from './contract'

export const voiceKey = (userId: string) => ['user', userId, 'mexerica-voice'] as const

/** Null while loading and on a server without voice: nothing about voice is shown. */
export function useVoiceCapabilities(userId: string): VoiceCapabilities | null {
  return (
    useQuery(
      {
        queryKey: [...voiceKey(userId), 'capabilities'],
        queryFn: () => window.api.mexericaVoiceCapabilities(),
        staleTime: 5 * 60 * 1000,
      },
      queryClient,
    ).data ?? null
  )
}

export function useVoiceKeys(userId: string, enabled: boolean): VoiceKey[] | undefined {
  return useVoiceKeysQuery(userId, enabled).data
}

/** The saved keys with their loading state, so a failed read is never shown as "no key". */
export function useVoiceKeysQuery(userId: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: [...voiceKey(userId), 'keys'],
      queryFn: () => window.api.mexericaVoiceKeys(),
      enabled,
    },
    queryClient,
  )
}

type KeyChange =
  | { kind: 'save'; provider: VoiceProvider; key: string }
  | { kind: 'test' | 'remove'; provider: VoiceProvider }

export function useVoiceKeyChange(userId: string) {
  return useMutation(
    {
      mutationFn: async (change: KeyChange) => {
        if (change.kind === 'save')
          return window.api.mexericaSaveVoiceKey(change.provider, change.key)
        if (change.kind === 'test') return window.api.mexericaTestVoiceKey(change.provider)
        await window.api.mexericaRemoveVoiceKey(change.provider)

        return null
      },
      onError: (err) => toast.apiError(t('Could not update the voice key'), err),
      onSettled: () => queryClient.invalidateQueries({ queryKey: [...voiceKey(userId), 'keys'] }),
    },
    queryClient,
  )
}
