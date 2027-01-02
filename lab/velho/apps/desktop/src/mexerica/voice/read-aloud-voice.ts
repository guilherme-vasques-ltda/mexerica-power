import { VOICE_PROVIDERS } from './contract.ts'

import type { VoiceCapabilities, VoiceKey, VoiceProvider } from './contract.ts'

/** Who reads replies aloud on this computer: its own voice, or a provider with the person's key. */
export type ReadAloudVoice = 'device' | VoiceProvider

const KEY = 'mexerica.voice.readAloud'

/** Saved per account, so a paid voice one person picked is never used for another. */
export function savedReadAloudVoice(userId: string): ReadAloudVoice {
  const saved =
    typeof localStorage === 'undefined' || !userId ? null : localStorage.getItem(`${KEY}.${userId}`)

  return VOICE_PROVIDERS.find((provider) => provider === saved) ?? 'device'
}

export function saveReadAloudVoice(userId: string, voice: ReadAloudVoice) {
  if (userId) localStorage.setItem(`${KEY}.${userId}`, voice)
}

/**
 * The voice actually used: a provider only while the server reads with it and the person's key
 * for it works. Otherwise the computer's own voice, never a paid provider nobody picked.
 */
export function readAloudVoice(
  chosen: ReadAloudVoice,
  voice: VoiceCapabilities | null,
  keys: VoiceKey[] | undefined,
): ReadAloudVoice {
  if (chosen === 'device' || !voice?.tts.includes(chosen)) return 'device'

  return keys?.some((key) => key.provider === chosen && key.status === 'ok') ? chosen : 'device'
}
