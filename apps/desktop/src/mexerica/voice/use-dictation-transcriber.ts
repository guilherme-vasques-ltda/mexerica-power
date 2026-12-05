import { useCallback, useEffect, useRef } from 'react'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'

import { voiceKey } from './use-voice'
import { savedVoiceToText, voiceToTextFailure, voiceToTextProvider } from './voice-to-text'

import type { VoiceCapabilities, VoiceKey } from './contract'

const INSECURE = `__ATLAS_API_ERROR__${JSON.stringify({ message: 'Voice needs HTTPS', code: 'voice_insecure_server' })}`

type Recording = { filename: string; bytes: Uint8Array; contentType?: string }

/** The offer and the keys, from the cache while fresh; a failed read leaves the server's dictation. */
async function voiceOffer(
  userId: string,
): Promise<{ voice: VoiceCapabilities | null; keys: VoiceKey[] | undefined }> {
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

  return { voice, keys }
}

/** A failure the person can act on, in their language, shown like a server error. */
function explained(err: unknown, voice: VoiceCapabilities | null): unknown {
  const text = voiceToTextFailure(parseAtlasError(err).code, voice)

  return text
    ? new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message: text, code: 'voice_to_text' })}`)
    : err
}

/**
 * Dictation's transcriber: the provider the person picked in Settings > Voice, read when each take
 * ends, or the server's own dictation.
 */
export function useDictationTranscriber() {
  const user = useCurrentUser()
  const userId = useRef(user?.id)
  // The account this window was opened for, `<user>@<server>`: a take is sent under it or not at all.
  const account = useRef<Promise<string | null> | null>(null)

  useEffect(() => {
    userId.current = user?.id
    account.current = user?.id ? window.api.mexericaDictationAccount().catch(() => null) : null
  }, [user?.id])

  return useCallback(async (teamId: string, file: Recording, prompt?: string) => {
    const at = userId.current
    const as = await account.current

    if (!at) return api.voiceTranscribe(teamId, file, prompt)
    if (!as) throw new Error('Not signed in')
    const { voice, keys } = await voiceOffer(at)

    if (at !== userId.current) throw new Error('The account changed while the take was sent')
    const provider = voiceToTextProvider(savedVoiceToText(at), voice, keys)

    try {
      // The server's dictation goes out like the person's own: same account, AI sharing notice,
      // no redirect, so a withdrawn consent or a switched account sends nothing.
      if (provider) return await window.api.mexericaTranscribe(as, provider, file, prompt)
      if (voice?.insecureServer) throw new Error(INSECURE)

      return await window.api.mexericaTranscribeOnServer(as, teamId, file, prompt)
    } catch (err) {
      // A plain-HTTP server that offers no voice keeps the Nuphos request exactly as it was; one
      // that offers voice never gets a recording in the clear.
      if (!voice && parseAtlasError(err).code === 'voice_insecure_server')
        return api.voiceTranscribe(teamId, file, prompt)

      throw explained(err, voice)
    }
  }, [])
}

/**
 * Whether the person's own key turns dictation into text here, so the team's voice plan does not
 * stand in the way.
 */
export function useOwnKeyDictation() {
  const user = useCurrentUser()
  const userId = useRef(user?.id)

  useEffect(() => {
    userId.current = user?.id
  }, [user?.id])

  return useCallback(async () => {
    const id = userId.current

    if (!id) return false
    const { voice, keys } = await voiceOffer(id)

    return voiceToTextProvider(savedVoiceToText(id), voice, keys) !== null
  }, [])
}
