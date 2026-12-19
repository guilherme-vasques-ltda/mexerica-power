import { useCallback, useEffect, useRef } from 'react'

import { api } from '../../api'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'

import { sendTake } from './dictation-take'
import { museWav } from './muse-wav'
import { TRANSCRIPTION_KEY_VAULT, useVoiceCapabilities, voiceKey } from './use-voice'
import {
  currentVoiceToTextAccount,
  personalDictationHeld,
  pickedVoiceProvider,
  savedVoiceToText,
  voiceToTextLost,
  voiceToTextFailure,
  voiceToTextProvider,
} from './voice-to-text'

import type { VoiceCapabilities } from './contract'
import type { DictationKey } from './dictation-offer'
import type { SavedKey } from './saved-keys'
import type { Recording } from './dictation-take'

/**
 * The offer and the keys, from the cache while fresh. `voice` is null when the server confirmed it
 * has no voice; `unknown` when it could not be asked, which only a person with no pick passes.
 */
async function voiceOffer(
  userId: string,
): Promise<{
  voice: VoiceCapabilities | null
  keys: DictationKey[] | undefined
  unknown: boolean
}> {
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
  // Deepgram's key is the one saved for transcription, read from that vault only when offered.
  const deepgram = voice?.dictation?.providers.includes('deepgram')
    ? await queryClient
        .fetchQuery({
          queryKey: TRANSCRIPTION_KEY_VAULT.queryKey(userId),
          queryFn: () => TRANSCRIPTION_KEY_VAULT.list(),
          staleTime: 60 * 1000,
        })
        .then((saved) =>
          saved.filter((key): key is SavedKey<'deepgram'> => key.provider === 'deepgram'),
        )
        .catch(() => [])
    : []

  return { voice, keys: keys && [...keys, ...deepgram], unknown }
}

/**
 * Dictation's transcriber: the provider the person picked in Settings > Voice, read when each take
 * ends, or the server's own dictation. `discarded` is asked right before anything is sent.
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

  return useCallback(
    (
      teamId: string | undefined,
      file: Recording,
      prompt: string | undefined,
      discarded: () => boolean,
    ) =>
      sendTake(
        {
          userId: () => userId.current,
          account: currentVoiceToTextAccount,
          signed: account.current,
          offer: voiceOffer,
          nuphos: (team, take, words) => api.voiceTranscribe(team, take, words),
          nuphosAs: (as, team, take, words) =>
            window.api.mexericaTranscribeAsNuphos(as, team, take, words),
          provider: (as, provider, take, words) =>
            window.api.mexericaTranscribe(as, provider, take, words),
          server: (as, team, take, words) =>
            window.api.mexericaTranscribeOnServer(as, team, take, words),
          toWav: museWav,
        },
        teamId,
        file,
        prompt,
        discarded,
      ),
    [],
  )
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

    // Read by the account dictation is sent under, and only while this window is that account.
    if (!signed || signed.account !== currentVoiceToTextAccount(id) || id !== userId.current)
      return false
    const chosen = savedVoiceToText(signed.account)

    // A pick opens the microphone, so the take says what to change instead of the plan.
    if (!signed.safe) return pickedVoiceProvider(chosen)
    const { voice, keys } = await voiceOffer(id)

    // A lost pick still opens the microphone, so the take says what to change instead of the plan.
    return voiceToTextProvider(chosen, voice, keys) !== null || voiceToTextLost(chosen, voice, keys)
  }, [])
}

/**
 * Dictation in a personal chat, with no team: `offered` while the server turns voice into text, and
 * `held` reads, before the microphone opens, the sentence saying what is missing, or null.
 */
export function usePersonalDictation() {
  const user = useCurrentUser()
  const userId = useRef(user?.id)
  const offered = Boolean(useVoiceCapabilities(user?.id ?? '')?.stt.length)

  useEffect(() => {
    userId.current = user?.id
  }, [user?.id])

  const held = useCallback(async (): Promise<string | null> => {
    const id = userId.current

    if (!id) return null
    const signed = await window.api.mexericaDictationAccount().catch(() => null)

    // The take itself refuses a switched account; here only what the person can fix is said.
    if (!signed || signed.account !== currentVoiceToTextAccount(id)) return null
    if (!signed.safe) return voiceToTextFailure('voice_insecure_server', null)
    const { voice, keys, unknown } = await voiceOffer(id)
    const code = personalDictationHeld(savedVoiceToText(signed.account), voice, keys, unknown)

    return code ? voiceToTextFailure(code, voice) : null
  }, [])

  return { offered, held }
}
