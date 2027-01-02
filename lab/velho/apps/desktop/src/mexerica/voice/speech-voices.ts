import { VOICE_PROVIDERS } from '../../../shared/mexerica/voice/providers.ts'

import type { SpeechChoice, VoiceProvider } from '../../../shared/mexerica/voice/providers.ts'

/** The model and voice that read aloud for one provider; a provider without models has none. */
export type { SpeechChoice }

export function speechModelLabel(model: string): string {
  switch (model) {
    case 'gpt-transcribe':
      return 'GPT-Transcribe'
    case 'gemini-3.5-transcribe':
      return 'Gemini 3.5 Transcribe'
    case 'gemini-3.8-flash-tts':
      return 'Gemini 3.8 Flash TTS'
    case 'gemini-3.8-flash-lite-tts':
      return 'Gemini 3.8 Flash Lite TTS'
    case 'grok-voice-transcribe-2.0':
      return 'Grok Voice Transcribe 2.0'
    case 'scribe_v3':
      return 'Scribe v3'
    case 'nova-3':
      return 'Nova-3'
    case 'eleven_v4_turbo':
      return 'Eleven v4 Turbo'
    case 'eleven_v4':
      return 'Eleven v4'
    default:
      return model
  }
}

/**
 * What a provider offers to read aloud, with the person's current choice. Voices from the person's
 * own account come with their names, absent from servers before them.
 */
export type SpeechVoiceOffer = {
  models: string[]
  voices: string[]
  chosen: SpeechChoice
  labels?: Record<string, string>
}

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
      { models?: unknown; voices?: unknown; chosen?: unknown; labels?: unknown } | undefined

    if (entry === undefined) continue
    const models = names(entry.models)
    const list = names(entry.voices)

    if (!models || !list?.length) throw new Error('Unexpected voice choice answer')
    const labels = labelsOf(entry.labels, list)

    offers[provider] = {
      models,
      voices: list,
      chosen: parseSpeechChoice(entry.chosen),
      ...(labels ? { labels } : {}),
    }
  }

  return offers
}

/** The names of listed voices only, each short plain text; anything else is left out. */
function labelsOf(value: unknown, voices: string[]): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const labels = Object.fromEntries(
    Object.entries(value).filter(
      ([id, name]) =>
        voices.includes(id) && typeof name === 'string' && name.length > 0 && name.length <= 80,
    ),
  )

  return Object.keys(labels).length ? labels : undefined
}

/** A voice name as people read it: its own name, or the id the providers list in lower case. */
export function voiceLabel(voice: string, labels?: Record<string, string>): string {
  return labels?.[voice] ?? voice.charAt(0).toUpperCase() + voice.slice(1)
}
