import { useCallback, useEffect, useRef } from 'react'

import { api } from '../../api'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'

import { voiceKey } from './use-voice'
import { savedVoiceToText, voiceToTextProvider } from './voice-to-text'

import type { VoiceProvider } from './contract'

type Recording = { filename: string; bytes: Uint8Array; contentType?: string }

/** The offer and the keys, from the cache while fresh; a failed read leaves the server's dictation. */
async function chosenProvider(userId: string): Promise<VoiceProvider | null> {
  const chosen = savedVoiceToText(userId)

  if (chosen === 'server') return null
  const [voice, keys] = await Promise.all([
    queryClient
      .fetchQuery({
        queryKey: [...voiceKey(userId), 'capabilities'],
        queryFn: () => window.api.mexericaVoiceCapabilities(),
        staleTime: 5 * 60 * 1000,
      })
      .catch(() => null),
    queryClient
      .fetchQuery({
        queryKey: [...voiceKey(userId), 'keys'],
        queryFn: () => window.api.mexericaVoiceKeys(),
        staleTime: 60 * 1000,
      })
      .catch(() => undefined),
  ])

  return voiceToTextProvider(chosen, voice, keys)
}

/**
 * Dictation's transcriber: the provider the person picked in Settings > Voice, read when each take
 * ends, or the server's own dictation.
 */
export function useDictationTranscriber() {
  const user = useCurrentUser()
  const userId = useRef(user?.id)

  useEffect(() => {
    userId.current = user?.id
  }, [user?.id])

  return useCallback(async (teamId: string, file: Recording, prompt?: string) => {
    const provider = userId.current ? await chosenProvider(userId.current) : null

    return provider
      ? window.api.mexericaTranscribe(provider, file, prompt)
      : api.voiceTranscribe(teamId, file, prompt)
  }, [])
}
