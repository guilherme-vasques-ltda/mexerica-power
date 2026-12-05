import { VOICE_PROVIDERS } from './contract.ts'

import type { VoiceProvider } from './contract.ts'

/** The model and voice that read aloud for one provider; a provider without models has none. */
export type SpeechChoice = { model: string | null; voice: string }

/** What a provider offers to read aloud, with the person's current choice. */
export type SpeechVoiceOffer = { models: string[]; voices: string[]; chosen: SpeechChoice }

const names = (value: unknown): string[] | null =>
  Array.isArray(value) && value.every((name) => typeof name === 'string' && name.length > 0)
    ? value
    : null

/** A choice as the server confirms it; anything else is not its answer. */
export function parseSpeechChoice(value: unknown): SpeechChoice {
  const choice = value as { model?: unknown; voice?: unknown } | null

  if (typeof choice?.voice !== 'string' || !choice.voice) throw new Error('Unexpected voice choice')
  if (choice.model !== null && typeof choice.model !== 'string')
    throw new Error('Unexpected voice choice')

  return { model: choice.model, voice: choice.voice }
}

/**
 * The offer per provider as the server sends it. A provider this app does not know is left out;
 * a broken entry for one it knows fails the whole answer, so a wrong list is never shown.
 */
export function parseSpeechVoices(
  value: unknown,
): Partial<Record<VoiceProvider, SpeechVoiceOffer>> {
  const voices = (value as { voices?: unknown } | null)?.voices

  if (!voices || typeof voices !== 'object' || Array.isArray(voices))
    throw new Error('Unexpected voice choice answer')
  const offers: Partial<Record<VoiceProvider, SpeechVoiceOffer>> = {}

  for (const provider of VOICE_PROVIDERS) {
    const entry = (voices as Record<string, unknown>)[provider] as
      { models?: unknown; voices?: unknown; chosen?: unknown } | undefined

    if (entry === undefined) continue
    const models = names(entry.models)
    const list = names(entry.voices)

    if (!models || !list?.length) throw new Error('Unexpected voice choice answer')
    offers[provider] = { models, voices: list, chosen: parseSpeechChoice(entry.chosen) }
  }

  return offers
}

/** A voice name as people read it: the providers list them in lower case. */
export function voiceLabel(voice: string): string {
  return voice.charAt(0).toUpperCase() + voice.slice(1)
}
