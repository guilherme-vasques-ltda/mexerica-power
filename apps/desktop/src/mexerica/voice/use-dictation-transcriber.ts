import { useCallback, useEffect, useRef } from 'react'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'

import { voiceKey } from './use-voice'
import {
  savedVoiceToText,
  voiceToTextFailure,
  voiceToTextHeld,
  voiceToTextLost,
  voiceToTextProvider,
} from './voice-to-text'

import type { VoiceCapabilities, VoiceKey } from './contract'

type Recording = { filename: string; bytes: Uint8Array; contentType?: string }

/**
 * The offer and the keys, from the cache while fresh. `voice` is null when the server confirmed it
 * has no voice; `unknown` when it could not be asked, which only a person with no pick passes.
 */
async function voiceOffer(
  userId: string,
): Promise<{ voice: VoiceCapabilities | null; keys: VoiceKey[] | undefined; unknown: boolean }> {
  let unknown = false
  const [voice, keys] = await Promise.all([
    queryClient
      .fetchQuery({
        queryKey: [...voiceKey(userId), 'capabilities'],
        queryFn: () => window.api.mexericaVoiceCapabilities(),
        staleTime: 5 * 60 * 1000,
      })
      .catch(() => {
        unknown = true

        return null
      }),
    queryClient
      .fetchQuery({
        queryKey: [...voiceKey(userId), 'keys'],
        queryFn: () => window.api.mexericaVoiceKeys(),
        staleTime: 60 * 1000,
      })
      .catch(() => undefined),
  ])

  return { voice, keys, unknown }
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
  const account = useRef<Promise<{ account: string; safe: boolean } | null> | null>(null)

  useEffect(() => {
    userId.current = user?.id
    account.current = user?.id ? window.api.mexericaDictationAccount().catch(() => null) : null
  }, [user?.id])

  return useCallback(async (teamId: string, file: Recording, prompt?: string) => {
    const at = userId.current
    const signed = await account.current

    // Decided by the server's address alone, before any voice request: on plain HTTP nothing of
    // voice is asked or sent, and dictation stays the Nuphos request exactly as it was.
    if (!at) return api.voiceTranscribe(teamId, file, prompt)
    const picked = savedVoiceToText(at)

    if (signed?.safe === false) {
      // A provider the person picked never becomes the server's dictation, here neither.
      if (picked && picked !== 'server')
        throw explained(
          new Error(
            `__ATLAS_API_ERROR__${JSON.stringify({ message: '', code: 'voice_insecure_server' })}`,
          ),
          null,
        )

      return api.voiceTranscribe(teamId, file, prompt)
    }
    if (!signed) throw new Error('Not signed in')
    const as = signed.account
    const { voice, keys, unknown } = await voiceOffer(at)

    if (at !== userId.current) throw new Error('The account changed while the take was sent')
    const chosen = savedVoiceToText(at)
    const provider = voiceToTextProvider(chosen, voice, keys)

    const held = voiceToTextHeld(chosen, voice, keys, unknown)

    if (held)
      throw explained(
        new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message: '', code: held })}`),
        voice,
      )

    try {
      // The server's dictation goes out like the person's own: same account, AI sharing notice,
      // no redirect, so a withdrawn consent or a switched account sends nothing.
      if (provider) return await window.api.mexericaTranscribe(as, provider, file, prompt)

      return await window.api.mexericaTranscribeOnServer(as, teamId, file, prompt)
    } catch (err) {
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
    // On plain HTTP nothing of voice is asked: the team's plan decides, as in Nuphos.
    const signed = await window.api.mexericaDictationAccount().catch(() => null)

    const chosen = savedVoiceToText(id)

    // A pick opens the microphone, so the take says what to change instead of the plan.
    if (signed?.safe === false) return !!chosen && chosen !== 'server'
    if (!signed || id !== userId.current) return false
    const { voice, keys } = await voiceOffer(id)

    // A lost pick still opens the microphone, so the take says what to change instead of the plan.
    return voiceToTextProvider(chosen, voice, keys) !== null || voiceToTextLost(chosen, voice, keys)
  }, [])
}
