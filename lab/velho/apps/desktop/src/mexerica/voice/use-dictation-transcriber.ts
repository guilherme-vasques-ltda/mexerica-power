import { useCallback, useEffect, useRef } from 'react'

import { dictationReserveProvider } from '../../../shared/mexerica/voice/voice-reserve'
import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { VOICE_PROMPT } from '../../components/agent/panel/voiceDictation'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { sendTake, TakeDiscarded } from './dictation-take'
import { localDictationOn, useLocalDictationOn } from './local-dictation'
import { modelChoiceHeld, savedModelSelection } from './model-selection'
import { museWav } from './muse-wav'
import { speechToTextName } from './providers'
import { TRANSCRIPTION_KEY_VAULT, useVoiceCapabilities, voiceKey } from './use-voice'
import { accountReserveFor } from './use-voice-reserve'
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
import type { Recording, TakeDeps } from './dictation-take'
import type { ModelKey } from './model-selection'
import type { SavedKey } from './saved-keys'

async function interruptibleTake<T>(
  invoke: (requestId: string) => Promise<T>,
  signal: AbortSignal,
) {
  if (signal.aborted) throw new TakeDiscarded()
  const requestId = crypto.randomUUID()
  const stop = () => {
    void window.api.mexericaStopSpeaking(requestId).catch(() => {})
  }

  signal.addEventListener('abort', stop, { once: true })
  try {
    const result = await invoke(requestId)

    if (signal.aborted) throw new TakeDiscarded()

    return result
  } finally {
    signal.removeEventListener('abort', stop)
  }
}

/**
 * The offer and the keys, from the cache while fresh. `voice` is null when the server confirmed it
 * has no voice; `unknown` when it could not be asked, which only a person with no pick passes.
 */
async function voiceOffer(userId: string): Promise<{
  voice: VoiceCapabilities | null
  keys: ModelKey[] | undefined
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
      .catch(() => null),
  ])
  // Deepgram's key is the one saved for transcription, read from that vault only when offered.
  const deepgram =
    voice?.dictation?.providers.includes('deepgram') ||
    voice?.modelCatalog?.stt.some((model) => model.provider === 'deepgram')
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

  return {
    voice,
    keys: keys || deepgram.length ? [...(keys ?? []), ...deepgram] : undefined,
    unknown,
  }
}

/** Who a take is sent as, and how each route reaches the main process. */
function takeDeps(
  userId: TakeDeps['userId'],
  signed: TakeDeps['signed'],
  signal: AbortSignal,
): TakeDeps<{ text: string; language: string | null }> {
  return {
    userId,
    account: currentVoiceToTextAccount,
    signed,
    offer: voiceOffer,
    nuphos: (team, take, words) => api.voiceTranscribe(team, take, words),
    nuphosAs: (as, team, take, words) =>
      window.api.mexericaTranscribeAsNuphos(as, team, take, words),
    provider: (as, provider, take, words, reserveRevision, hintsVersion, model) =>
      interruptibleTake(
        (requestId) =>
          window.api.mexericaTranscribe(
            as,
            provider,
            take,
            words,
            reserveRevision,
            requestId,
            hintsVersion === 1 ? locale : undefined,
            ...(model !== undefined ? [model] : []),
          ),
        signal,
      ),
    reserve: (id, offer, provider) => accountReserveFor(id, 'dictation', offer, provider),
    reserveUsed: (name) => {
      const provider = dictationReserveProvider(name)

      if (provider)
        toast.info(t('Reserve service used: {provider}', { provider: speechToTextName(provider) }))
    },
    server: (as, team, take, words) =>
      interruptibleTake(
        (requestId) => window.api.mexericaTranscribeOnServer(as, team, take, words, requestId),
        signal,
      ),
    local: (wav) => window.api.mexericaTranscribeLocally!(wav.bytes),
    toWav: museWav,
  }
}

/**
 * A recording made outside a chat (a meeting, dictation in other apps, a question about the
 * screen), sent where the chat's microphone sends: the person's own key or the server's dictation.
 * `recordedBy`, `<user>@<server>`, refuses a recording another account made. Throws `TakeDiscarded`
 * once `current` is false, before anything is sent.
 */
export async function transcribeRecording(
  teamId: string,
  file: Recording,
  current: () => boolean,
  recordedBy: string | null,
): Promise<string> {
  const signed = (await window.api.mexericaDictationAccount?.()) ?? null
  const userId = signed?.account.slice(0, signed.account.lastIndexOf('@'))

  if (signed && recordedBy && recordedBy !== signed.account)
    throw new Error('The account changed while the take was sent')
  const reply = await sendTake(
    takeDeps(() => userId, Promise.resolve(signed), new AbortController().signal),
    teamId,
    file,
    VOICE_PROMPT,
    () => !current(),
  )

  return typeof reply?.text === 'string' ? reply.text : ''
}

/** Why a recording got no text, in words the person can act on; null when only a retry helps. */
export function recordingFailure(err: unknown): string | null {
  const { code, message } = parseAtlasError(err)

  if (code === 'voice_to_text') return message

  return voiceToTextFailure(code === 'subscription_required' ? 'voice_key_missing' : code, null)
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
      signal: AbortSignal,
    ) =>
      sendTake(
        takeDeps(() => userId.current, account.current, signal),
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
    const expected = currentVoiceToTextAccount(id)

    if (!signed || !expected || signed.account !== expected || id !== userId.current) return false
    if (localDictationOn(signed.account) || savedModelSelection(signed.account, 'stt')) return true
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
  const voice = useVoiceCapabilities(user?.id ?? '')
  const local = useLocalDictationOn(currentVoiceToTextAccount(user?.id))
  const offered = local || Boolean(voice?.stt.length || voice?.modelCatalog?.stt.length)

  useEffect(() => {
    userId.current = user?.id
  }, [user?.id])

  const held = useCallback(async (): Promise<string | null> => {
    const id = userId.current

    if (!id) return null
    const signed = await window.api.mexericaDictationAccount().catch(() => null)

    // The take itself refuses a switched account; here only what the person can fix is said.
    const expected = currentVoiceToTextAccount(id)

    if (!signed || !expected || signed.account !== expected) return null
    if (localDictationOn(signed.account)) return null
    if (!signed.safe) return voiceToTextFailure('voice_insecure_server', null)
    const { voice, keys, unknown } = await voiceOffer(id)
    const model = savedModelSelection(signed.account, 'stt')
    const code = model
      ? unknown
        ? 'voice_provider_unreachable'
        : modelChoiceHeld('stt', voice?.modelCatalog, model, keys)
      : personalDictationHeld(savedVoiceToText(signed.account), voice, keys, unknown)

    return code ? voiceToTextFailure(code, voice) : null
  }, [])

  return { offered, held }
}
