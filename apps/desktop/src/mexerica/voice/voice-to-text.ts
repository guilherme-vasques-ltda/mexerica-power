import { parseAtlasError } from '../../api/errors.ts'
import { t } from '../../i18n/index.ts'

import { dictationChoices } from './dictation-offer.ts'
import { VOICE_MODEL_CHANGED } from './model-selection.ts'

import type { VoiceCapabilities } from './contract'
import type { SpeechToText } from './dictation-offer.ts'
import type { ModelKey } from './model-selection.ts'

/** Who turns dictation into text: the server's own dictation, or a provider with the person's key. */
export type VoiceToText = 'server' | SpeechToText

const PICKS: readonly string[] = [
  'server',
  'openai',
  'google',
  'xai',
  'deepgram',
  'elevenlabs',
  'meta',
]

const KEY = 'mexerica.voice.voiceToText'

const browserStorage = (): Storage | undefined =>
  typeof localStorage === 'undefined' ? undefined : localStorage

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * The account a pick belongs to, `<user>@<server>` as electron/auth/accounts.ts `accountKey`: the
 * same user id on another server is another person.
 */
export function voiceToTextAccount(userId: string | undefined, api: string): string | null {
  if (!userId) return null
  let server = api.trim()

  try {
    const url = new URL(server)

    if (LOOPBACK.has(url.hostname)) url.hostname = '127.0.0.1'
    server = url.origin
  } catch {
    while (server.endsWith('/')) server = server.slice(0, -1)
  }

  return `${userId}@${server}`
}

/** The account in use in this window, or null when signed out. */
export function currentVoiceToTextAccount(userId: string | undefined): string | null {
  if (!userId || typeof window === 'undefined' || !window.api?.apiUrlSync) return null

  return voiceToTextAccount(userId, window.api.apiUrlSync())
}

/** Saved per account, so a paid provider one person picked is never used for another. Null: never picked. */
export function savedVoiceToText(
  account: string | null | undefined,
  storage: Pick<Storage, 'getItem'> | undefined = browserStorage(),
): VoiceToText | null {
  const saved = !storage || !account ? null : storage.getItem(`${KEY}.${account}`)

  return saved && PICKS.includes(saved) ? (saved as VoiceToText) : null
}

export function saveVoiceToText(
  account: string | null | undefined,
  choice: VoiceToText,
  storage: Pick<Storage, 'setItem'> | undefined = browserStorage(),
) {
  if (account && storage) storage.setItem(`${KEY}.${account}`, choice)
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(VOICE_MODEL_CHANGED))
}

/** Whether a provider was picked, which keeps Settings > Voice reachable to change it. */
export const pickedVoiceProvider = (chosen: VoiceToText | null): boolean =>
  chosen !== null && chosen !== 'server'

/** The providers offered for dictation whose key works, Deepgram's from the transcription vault. */
export const usableForDictation = (
  voice: VoiceCapabilities | null | undefined,
  keys: ModelKey[] | undefined,
) =>
  dictationChoices(voice).filter((provider) =>
    keys?.some((key) => key.provider === provider && key.status === 'ok'),
  )

/**
 * The provider actually used, only while the server transcribes with it and the person's key for it
 * works. Until the person picks, a saved key that works is used, since the server's own dictation
 * needs a key the server may not have; "Standard dictation" picked keeps the server's. A provider
 * the person picked is never swapped for another key or the server's dictation.
 */
export function voiceToTextProvider(
  chosen: VoiceToText | null,
  voice: VoiceCapabilities | null | undefined,
  keys: ModelKey[] | undefined,
): SpeechToText | null {
  if (chosen === 'server' || !voice) return null
  const usable = usableForDictation(voice, keys)

  if (chosen) return usable.includes(chosen) ? chosen : null

  return usable[0] ?? null
}

/**
 * Why a take is refused before anything is sent, or null to send it. A picked provider is never
 * swapped: not when its key is lost, nor when the offer could not be read (`unknown`), since the
 * server's dictation may go to another provider.
 */
export function voiceToTextHeld(
  chosen: VoiceToText | null,
  voice: VoiceCapabilities | null | undefined,
  keys: ModelKey[] | undefined,
  unknown: boolean,
): 'voice_key_lost' | 'voice_provider_unreachable' | null {
  if (!voiceToTextLost(chosen, voice, keys)) return null

  return unknown ? 'voice_provider_unreachable' : 'voice_key_lost'
}

/**
 * A provider the person picked that cannot be used now: no valid offer with it, or no working key
 * for it. Dictation is refused until they pick again, never sent elsewhere, not even to the
 * server's own dictation.
 */
export function voiceToTextLost(
  chosen: VoiceToText | null,
  voice: VoiceCapabilities | null | undefined,
  keys: ModelKey[] | undefined,
): boolean {
  return !!chosen && chosen !== 'server' && voiceToTextProvider(chosen, voice, keys) === null
}

/**
 * What the person reads when dictation fails, by the error code only: what happened and what to do.
 * Null keeps the original error.
 */
export function voiceToTextFailure(
  code: string | undefined,
  voice: VoiceCapabilities | null | undefined,
): string | null {
  const needsKey = t('Add a voice key in Settings > Voice to use the microphone.')
  const text: Record<string, string> = {
    voice_key_missing: needsKey,
    voice_key_invalid: t('Your voice key stopped working. Check it in Settings > Voice.'),
    voice_key_lost: t('The voice key you chose is not working. Change it in Settings > Voice.'),
    voice_provider_refused: t(
      'This key cannot turn voice into text at its provider. Pick another in Settings > Voice.',
    ),
    voice_provider_limited: t(
      'The provider is limiting requests. Wait a few minutes and try again.',
    ),
    voice_provider_unreachable: t('Could not reach the voice provider. Try again.'),
    voice_provider_no_credit: t(
      'Your account at this provider has no credit left. Add credit there and try again.',
    ),
    voice_provider_timeout: t('The provider took too long to answer. Try again.'),
    voice_recording_too_long: t(
      'The recording is too long for this provider. Record a shorter message.',
    ),
    voice_dictation_provider_unavailable: t(
      'This server no longer offers the provider you chose. Pick another in Settings > Voice.',
    ),
    voice_choice_invalid: t('This model or voice is not offered. Pick another one.'),
    voice_muse_terms_required: t(
      'Before using Muse, read and accept the notice about Meta in Settings > Voice.',
    ),
    voice_offline: t('Could not reach the server. Try again.'),
    voice_unreachable: t('Could not reach the server. Try again.'),
    voice_transcription_limited: t('Too many voice-to-text requests. Try again later.'),
    voice_cost_cap_reached: t(
      'You reached the monthly voice cap you set. Raise or remove it in Settings > Voice.',
    ),
    voice_audio_invalid: t('This recording format is not supported.'),
    recording_too_large: t('The recording is too long to transcribe.'),
    voice_personal_key: t(
      'To dictate in a personal chat, use your own voice key in Settings > Voice.',
    ),
    voice_local_unavailable: t(
      'Dictation on this computer is not in this version of the app. Turn it off in Settings > Voice to use another service.',
    ),
    voice_local_missing: t(
      'The speech model is not on this computer. Download it again in Settings > Voice.',
    ),
    voice_local_failed: t('Dictation on this computer stopped. Try again.'),
    voice_insecure_server: t(
      'Voice needs a server with HTTPS. This server uses plain HTTP, so voice is off here to keep your keys and messages private.',
    ),
  }

  if (code === 'voice_unavailable') return dictationChoices(voice).length ? needsKey : null

  return (code && text[code]) || null
}

/** Another recording, or a change in Settings > Voice, comes before any retry of these. */
const NOT_AGAIN = new Set([
  'recording_too_large',
  'voice_audio_invalid',
  'voice_choice_invalid',
  'voice_cost_cap_reached',
  'voice_dictation_provider_unavailable',
  'voice_insecure_server',
  'voice_key_invalid',
  'voice_key_lost',
  'voice_key_missing',
  'voice_local_missing',
  'voice_local_unavailable',
  'voice_muse_terms_required',
  'voice_personal_key',
  'voice_provider_refused',
  'voice_recording_too_long',
  'voice_unavailable',
])

/** Whether sending the same recording again, as it is, may still turn it into text. */
export function dictationMayWorkAgain(err: unknown): boolean {
  const { code, details, message } = parseAtlasError(err)

  if (code) return !NOT_AGAIN.has(code === 'voice_to_text' ? String(details) : code)

  // Audio this computer cannot read, or a take whose account is not the one signed in.
  return (
    (err as { name?: unknown } | null)?.name !== 'EncodingError' &&
    !/^(?:Not signed in|The account changed)/.test(message)
  )
}

/**
 * Why dictation in a personal chat, with no team, is refused, or null to send it. The server's own
 * dictation is charged to a team, so here only the person's own key turns voice into text.
 */
export function personalDictationHeld(
  chosen: VoiceToText | null,
  voice: VoiceCapabilities | null | undefined,
  keys: ModelKey[] | undefined,
  unknown: boolean,
): 'voice_key_lost' | 'voice_provider_unreachable' | 'voice_personal_key' | null {
  if (voiceToTextProvider(chosen, voice, keys)) return null

  return (
    voiceToTextHeld(chosen, voice, keys, unknown) ??
    (unknown ? 'voice_provider_unreachable' : 'voice_personal_key')
  )
}
