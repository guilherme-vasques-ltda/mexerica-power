import { useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { parseAudioChoice, parseBotAudioTools } from './audio-tools'
import { voiceKey } from './use-voice'

import type { AudioToolsChoice, BotAudioTools } from './audio-tools'
import type { VoiceProvider } from './contract'

const problemText = (code: string | undefined) =>
  code === 'voice_audio_tools_off'
    ? t('Turn the service on in Settings > Voice first.')
    : t('Something went wrong')

const audioKey = (userId: string) => [...voiceKey(userId), 'audio-tools'] as const

/** One service's choice, asked only where the server offers audio tools. */
export function useAudioChoice(
  userId: string,
  teamId: string,
  service: VoiceProvider,
  enabled: boolean,
) {
  return useQuery(
    {
      queryKey: [...audioKey(userId), service],
      queryFn: async () =>
        parseAudioChoice(await window.api.mexericaAudioTools(teamId, { service })),
      enabled: enabled && Boolean(userId && teamId),
      staleTime: 60 * 1000,
    },
    queryClient,
  )
}

export function useSaveAudioChoice(userId: string, teamId: string, service: VoiceProvider) {
  return useMutation(
    {
      mutationFn: async (choice: AudioToolsChoice) =>
        parseAudioChoice(await window.api.mexericaAudioTools(teamId, { service }, choice)),
      networkMode: 'always',
      onError: (err) =>
        toast.apiError(t('Could not change the audio tools'), err, {
          safeDescription: problemText,
        }),
      onSuccess: (choice) => queryClient.setQueryData([...audioKey(userId), service], choice),
      onSettled: () => queryClient.invalidateQueries({ queryKey: audioKey(userId) }),
    },
    queryClient,
  )
}

/** One Bot's switch per service; null for a Bot that is not the person's own or a failed read. */
export function useBotAudioTools(userId: string, teamId: string, botId: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: [...audioKey(userId), 'bot', teamId, botId],
      queryFn: () =>
        window.api
          .mexericaAudioTools(teamId, { botId })
          .then(parseBotAudioTools)
          .catch(() => null),
      enabled: enabled && Boolean(userId && teamId && botId),
      staleTime: 60 * 1000,
    },
    queryClient,
  )
}

export function useSaveBotAudioTools(userId: string, teamId: string, botId: string) {
  return useMutation(
    {
      mutationFn: async (services: Partial<Record<VoiceProvider, boolean>>) =>
        parseBotAudioTools(await window.api.mexericaAudioTools(teamId, { botId }, { services })),
      networkMode: 'always',
      onError: (err) =>
        toast.apiError(t('Could not change the audio tools'), err, {
          safeDescription: problemText,
        }),
      onSuccess: (view) =>
        queryClient.setQueryData<BotAudioTools | null>(
          [...audioKey(userId), 'bot', teamId, botId],
          view,
        ),
      onSettled: () => queryClient.invalidateQueries({ queryKey: audioKey(userId) }),
    },
    queryClient,
  )
}
