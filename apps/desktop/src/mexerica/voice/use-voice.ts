import { useQuery } from '@tanstack/react-query'

import { queryClient } from '../../lib/query/client'

import type { VoiceCapabilities } from './contract'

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
