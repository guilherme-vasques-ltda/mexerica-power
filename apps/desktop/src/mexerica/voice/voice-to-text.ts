import type { VoiceCapabilities, VoiceKey, VoiceProvider } from './contract'

/** Who turns dictation into text: the server's own dictation, or a provider with the person's key. */
export type VoiceToText = 'server' | VoiceProvider

const KEY = 'mexerica.voice.voiceToText'

/** Saved per account, so a paid provider one person picked is never used for another. */
export function savedVoiceToText(userId: string | undefined): VoiceToText {
  const saved =
    typeof localStorage === 'undefined' || !userId ? null : localStorage.getItem(`${KEY}.${userId}`)

  return saved === 'openai' || saved === 'google' || saved === 'xai' ? saved : 'server'
}

export function saveVoiceToText(userId: string, choice: VoiceToText) {
  if (userId) localStorage.setItem(`${KEY}.${userId}`, choice)
}

/**
 * The provider actually used: only while the server transcribes with it and the person's key for
 * it works. Otherwise the server's own dictation, as before, never a paid provider nobody picked.
 */
export function voiceToTextProvider(
  chosen: VoiceToText,
  voice: VoiceCapabilities | null | undefined,
  keys: VoiceKey[] | undefined,
): VoiceProvider | null {
  if (chosen === 'server' || !voice?.stt.includes(chosen)) return null

  return keys?.some((key) => key.provider === chosen && key.status === 'ok') ? chosen : null
}
