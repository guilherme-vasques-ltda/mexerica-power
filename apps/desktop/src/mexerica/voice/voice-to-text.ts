import { t } from '../../i18n/index.ts'

import type { VoiceCapabilities, VoiceKey, VoiceProvider } from './contract'

/** Who turns dictation into text: the server's own dictation, or a provider with the person's key. */
export type VoiceToText = 'server' | VoiceProvider

const KEY = 'mexerica.voice.voiceToText'

/** Saved per account, so a paid provider one person picked is never used for another. Null: never picked. */
export function savedVoiceToText(userId: string | undefined): VoiceToText | null {
  const saved =
    typeof localStorage === 'undefined' || !userId ? null : localStorage.getItem(`${KEY}.${userId}`)

  return saved === 'server' || saved === 'openai' || saved === 'google' || saved === 'xai'
    ? saved
    : null
}

export function saveVoiceToText(userId: string, choice: VoiceToText) {
  if (userId) localStorage.setItem(`${KEY}.${userId}`, choice)
}

const usableFor = (voice: VoiceCapabilities, keys: VoiceKey[] | undefined) =>
  voice.stt.filter((provider) =>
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
  keys: VoiceKey[] | undefined,
): VoiceProvider | null {
  if (chosen === 'server' || !voice) return null
  const usable = usableFor(voice, keys)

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
  keys: VoiceKey[] | undefined,
  unknown: boolean,
): 'voice_key_lost' | 'voice_provider_unreachable' | null {
  if (voiceToTextLost(chosen, voice, keys)) return 'voice_key_lost'

  return unknown && chosen && chosen !== 'server' ? 'voice_provider_unreachable' : null
}

/**
 * A provider the person picked that cannot be used now, its key broken or gone or the server no
 * longer transcribing with it: dictation is refused until they pick again, never sent elsewhere.
 */
export function voiceToTextLost(
  chosen: VoiceToText | null,
  voice: VoiceCapabilities | null | undefined,
  keys: VoiceKey[] | undefined,
): boolean {
  if (!chosen || chosen === 'server' || !voice?.stt.length) return false

  return !usableFor(voice, keys).includes(chosen)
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
    voice_transcription_limited: t('Too many voice-to-text requests. Try again later.'),
    voice_audio_invalid: t('This recording format is not supported.'),
    recording_too_large: t('The recording is too long to transcribe.'),
    voice_insecure_server: t(
      'Voice needs a server with HTTPS. This server uses plain HTTP, so voice is off here to keep your keys and messages private.',
    ),
  }

  if (code === 'voice_unavailable') return voice?.stt.length ? needsKey : null

  return (code && text[code]) || null
}
