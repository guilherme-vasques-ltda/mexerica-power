import { useMutation, useMutationState, useQuery } from '@tanstack/react-query'

import { parseAtlasError } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { refreshBotTranscriptions } from '../bot-tools/use-bot-tools'

import { availableVoiceKeyProviders, keysOnlyToRemove, savedKeysAfterRead } from './contract'
import { liveCallOptionsRoot } from './realtime-contract'
import { withVoiceSettings } from './settings-nav'
import { useLocalDictation } from './use-local-dictation'
import { useModelSelection } from './use-model-selection'
import { currentVoiceToTextAccount, pickedVoiceProvider, savedVoiceToText } from './voice-to-text'

import type { VoiceCapabilities, VoiceKey } from './contract'
import type { VoiceKeyProvider } from '../../../shared/mexerica/voice/model-catalog'
import type { SavedKey } from './saved-keys'
import type {
  TranscriptionCapabilities,
  TranscriptionChoiceState,
  TranscriptionPreferenceChange,
  TranscriptionProvider,
} from './transcription'
import type { SettingsNavGroup } from '../../views/settings/settingsNav'

export const voiceKey = (userId: string) => ['user', userId, 'mexerica-voice'] as const

/** Null while loading and on a server without voice: nothing about voice is shown. */
export function useVoiceCapabilities(userId: string, teamId?: string): VoiceCapabilities | null {
  return (
    useQuery(
      {
        queryKey: teamId
          ? [...voiceKey(userId), 'capabilities', teamId]
          : [...voiceKey(userId), 'capabilities'],
        queryFn: () =>
          teamId
            ? window.api.mexericaVoiceCapabilities(teamId)
            : window.api.mexericaVoiceCapabilities(),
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
 * Settings with Voice listed where the server offers voice or transcription, while a saved key
 * remains, or while a picked provider does, so the pick can always be changed. Dictation on this
 * computer lists it too, whatever the server offers.
 */
export function useVoiceSettingsNav(groups: SettingsNavGroup[], userId: string) {
  const voice = useVoiceCapabilities(userId)
  const saved = useSavedVoiceKeys(userId, !availableVoiceKeyProviders(voice).length)
  const transcription = useTranscriptionCapabilities(userId)
  const transcriptionKey = useTranscriptionKeysQuery(userId, !transcription?.personalKey)
  const account = currentVoiceToTextAccount(userId)
  const reading = useModelSelection(account, 'tts')
  const dictation = useModelSelection(account, 'stt')
  const local = useLocalDictation(account)

  return withVoiceSettings(
    groups,
    voice,
    Boolean(transcription) ||
      Boolean(transcriptionKey.data?.length) ||
      keysOnlyToRemove(voice, saved.keys).length > 0 ||
      (!voice && saved.offline) ||
      Boolean(reading || dictation) ||
      local.shown ||
      pickedVoiceProvider(savedVoiceToText(account)),
  )
}

/** Where one kind of saved key lives: voice keys or the transcription key, the same way. */
export type KeyVault<P extends string> = {
  queryKey: (userId: string) => readonly unknown[]
  list: () => Promise<SavedKey<P>[]>
  save: (provider: P, key: string) => Promise<SavedKey<P>>
  test: (provider: P) => Promise<SavedKey<P>>
  remove: (provider: P) => Promise<void>
  failed: () => string
  /** What a refused change says, by its code; without it, the server's own text shows. */
  problem?: (code: string | undefined) => string
  /** Reads that depend on this key, read again once it is saved or removed. */
  dependents?: () => Promise<unknown>
}

export const VOICE_KEY_VAULT: KeyVault<VoiceKeyProvider> = {
  queryKey: (userId) => [...voiceKey(userId), 'keys'],
  list: () => window.api.mexericaVoiceKeys(),
  save: (provider, key) => window.api.mexericaSaveVoiceKey(provider, key),
  test: (provider) => window.api.mexericaTestVoiceKey(provider),
  remove: (provider) => window.api.mexericaRemoveVoiceKey(provider),
  failed: () => t('Could not update the voice key'),
}

export const TRANSCRIPTION_KEY_VAULT: KeyVault<TranscriptionProvider> = {
  queryKey: (userId) => [...voiceKey(userId), 'transcription', 'keys'],
  list: () => window.api.mexericaTranscriptionKeys(),
  save: (provider, key) => window.api.mexericaSaveTranscriptionKey(key, provider),
  test: (provider) => window.api.mexericaTestTranscriptionKey(provider),
  remove: (provider) => window.api.mexericaRemoveTranscriptionKey(provider),
  failed: () => t('Could not update the transcription key'),
  dependents: refreshBotTranscriptions,
}

/**
 * A save is already on its way when it gets here: the mutation cache holds only the request, never
 * the key, even when it would pause offline.
 */
type KeyChange<P extends string> =
  | { kind: 'save'; provider: P; sent: Promise<SavedKey<P>> }
  | { kind: 'test' | 'remove'; provider: P }

export function useVoiceKeyChange<P extends string>(userId: string, vault: KeyVault<P>) {
  const queryKey = vault.queryKey(userId)
  const filters = { mutationKey: [...queryKey, 'change'], exact: true } as const
  const pending = useMutationState(
    {
      filters: { ...filters, status: 'pending' },
      select: (mutation) => mutation.state.variables as KeyChange<P>,
    },
    queryClient,
  ).at(0)

  const { mutate, mutateAsync } = useMutation(
    {
      mutationKey: filters.mutationKey,
      mutationFn: async (change: KeyChange<P>) => {
        if (change.kind === 'save') return change.sent
        if (change.kind === 'test') return vault.test(change.provider)
        await vault.remove(change.provider)

        return null
      },
      // Never held back offline: the request fails at once instead of waiting in the cache.
      networkMode: 'always',
      // A broken answer still tells the person it failed, without its body. A test shows its own
      // outcome next to the key.
      onError: (err, change) => {
        if (change.kind === 'test') return
        toast.apiError(
          vault.failed(),
          err,
          vault.problem
            ? { safeDescription: vault.problem }
            : { fallback: t('Something went wrong') },
        )
      },
      // The confirmed answer shows at once, even if reading the list again fails.
      onSuccess: (key, change) =>
        queryClient.setQueryData<SavedKey<P>[]>(queryKey, (keys) =>
          keys === undefined
            ? keys
            : [
                ...keys.filter((saved) => saved.provider !== change.provider),
                ...(key ? [key] : []),
              ],
        ),
      // A key saved or removed may list other models, so its live call options are read again.
      // The bots' transcription switches follow the key without waiting for their next read.
      onSettled: (_key, _err, change) =>
        Promise.all([
          queryClient.invalidateQueries({ queryKey }),
          queryClient.invalidateQueries({ queryKey: liveCallOptionsRoot(voiceKey(userId)) }),
          change.kind === 'test' ? null : vault.dependents?.(),
        ]),
    },
    queryClient,
  )

  return { pending, isBusy: () => queryClient.isMutating(filters) > 0, mutate, mutateAsync }
}

/** Null while loading and on a server without transcription: the section is not shown. */
export function useTranscriptionCapabilities(userId: string): TranscriptionCapabilities | null {
  return (
    useQuery(
      {
        queryKey: [...voiceKey(userId), 'transcription', 'capabilities'],
        queryFn: () => window.api.mexericaTranscriptionCapabilities(),
        staleTime: 5 * 60 * 1000,
      },
      queryClient,
    ).data ?? null
  )
}

export function useTranscriptionKeysQuery(userId: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: TRANSCRIPTION_KEY_VAULT.queryKey(userId),
      queryFn: () => TRANSCRIPTION_KEY_VAULT.list(),
      enabled,
      retry: false,
    },
    queryClient,
  )
}

/** This month's managed minutes; null where the server offers no managed service. */
export function useTranscriptionUsage(userId: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: [...voiceKey(userId), 'transcription', 'usage'],
      queryFn: () => window.api.mexericaTranscriptionUsage(),
      enabled,
    },
    queryClient,
  ).data
}

const choiceKey = (userId: string) => [...voiceKey(userId), 'transcription', 'preference']

/** The person's provider and sources; read only where the server offers the choice. */
export function useTranscriptionPreference(userId: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: choiceKey(userId),
      queryFn: () => window.api.mexericaTranscriptionPreference(),
      enabled,
      retry: false,
    },
    queryClient,
  )
}

/** Saves one change; the confirmed answer shows at once, and a refusal says why. */
export function useTranscriptionPreferenceChange(userId: string) {
  return useMutation(
    {
      mutationFn: (change: TranscriptionPreferenceChange) =>
        window.api.mexericaSaveTranscriptionPreference(change),
      networkMode: 'always',
      onError: (err) => {
        toast.apiError(t('Could not save your transcription choice'), err, {
          fallback: t('Something went wrong'),
        })
      },
      onSuccess: (state: TranscriptionChoiceState | null) => {
        if (state) queryClient.setQueryData(choiceKey(userId), state)
      },
      onSettled: () => queryClient.invalidateQueries({ queryKey: choiceKey(userId) }),
    },
    queryClient,
  )
}
