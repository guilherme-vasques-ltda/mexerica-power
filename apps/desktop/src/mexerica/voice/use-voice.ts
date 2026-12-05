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

/**
 * A save is already on its way when it gets here: the mutation cache holds only the request, never
 * the key, even when it would pause offline.
 */
type KeyChange =
  | { kind: 'save'; provider: VoiceProvider; sent: Promise<VoiceKey> }
  | { kind: 'test' | 'remove'; provider: VoiceProvider }

export function useVoiceKeyChange(userId: string) {
  return useMutation(
    {
      mutationFn: async (change: KeyChange) => {
        if (change.kind === 'save') return change.sent
        if (change.kind === 'test') return window.api.mexericaTestVoiceKey(change.provider)
        await window.api.mexericaRemoveVoiceKey(change.provider)

        return null
      },
      // Never held back offline: the request fails at once instead of waiting in the cache.
      networkMode: 'always',
      // A broken answer still tells the person it failed, without its body.
      onError: (err) =>
        toast.apiError(t('Could not update the voice key'), err, {
          fallback: t('Something went wrong'),
        }),
      // The confirmed answer shows at once, even if reading the list again fails.
      onSuccess: (key, change) =>
        queryClient.setQueryData<VoiceKey[]>([...voiceKey(userId), 'keys'], (keys) =>
          keys === undefined
            ? keys
            : [
                ...keys.filter((saved) => saved.provider !== change.provider),
                ...(key ? [key] : []),
              ],
        ),
      onSettled: () => queryClient.invalidateQueries({ queryKey: [...voiceKey(userId), 'keys'] }),
    },
    queryClient,
  )
}
