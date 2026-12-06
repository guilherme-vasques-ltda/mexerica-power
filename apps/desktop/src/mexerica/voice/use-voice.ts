import { useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { parseAtlasError } from '../../api/errors'

import { keysOnlyToRemove, savedKeysAfterRead } from './contract'
import { liveCallOptionsRoot } from './realtime-contract'
import { withVoiceSettings } from './settings-nav'
import { currentVoiceToTextAccount, pickedVoiceProvider, savedVoiceToText } from './voice-to-text'

import type { VoiceCapabilities, VoiceKey, VoiceProvider } from './contract'
import type { SettingsNavGroup } from '../../views/settings/settingsNav'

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

/** Fetches the offer again, as when the server stopped reading with a provider. */
export function refreshVoiceCapabilities(userId: string) {
  void queryClient.invalidateQueries({ queryKey: [...voiceKey(userId), 'capabilities'] })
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
 * The saved keys where voice is off or offers no keys: only to remove them. A server without voice
 * answers with an error, read as none, and is not asked again.
 */
export function useSavedVoiceKeys(userId: string, enabled: boolean) {
  const query = useQuery(
    {
      queryKey: [...voiceKey(userId), 'keys'],
      queryFn: () => window.api.mexericaVoiceKeys(),
      enabled,
      retry: false,
    },
    queryClient,
  )

  const read = query.isError ? { code: parseAtlasError(query.error).code } : (query.data ?? [])

  return { ...savedKeysAfterRead(query.data ?? [], read), retry: () => void query.refetch() }
}

/**
 * Settings with Voice listed where the server offers it, while a saved key remains, or while a
 * picked provider does, so the pick can always be changed.
 */
export function useVoiceSettingsNav(groups: SettingsNavGroup[], userId: string) {
  const voice = useVoiceCapabilities(userId)
  const saved = useSavedVoiceKeys(userId, !voice?.keys.length)

  return withVoiceSettings(
    groups,
    voice,
    keysOnlyToRemove(voice, saved.keys).length > 0 ||
      (!voice && saved.offline) ||
      pickedVoiceProvider(savedVoiceToText(currentVoiceToTextAccount(userId))),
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
      // A broken answer still tells the person it failed, without its body. A test shows its own
      // outcome next to the key.
      onError: (err, change) => {
        if (change.kind === 'test') return
        toast.apiError(t('Could not update the voice key'), err, {
          fallback: t('Something went wrong'),
        })
      },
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
      // A key saved or removed may list other models, so its live call options are read again.
      onSettled: () =>
        Promise.all([
          queryClient.invalidateQueries({ queryKey: [...voiceKey(userId), 'keys'] }),
          queryClient.invalidateQueries({ queryKey: liveCallOptionsRoot(voiceKey(userId)) }),
        ]),
    },
    queryClient,
  )
}
