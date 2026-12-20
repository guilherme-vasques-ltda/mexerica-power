import type { VoiceCapabilities, VoiceProvider } from './contract.ts'
import type { SavedKey } from './saved-keys.ts'

/**
 * Providers added to dictation after the first ones, each on the person's own key: Deepgram (the
 * key saved for transcription), ElevenLabs Scribe and Meta's Muse (keys saved for voice).
 */
export const DICTATION_PROVIDERS = ['deepgram', 'elevenlabs', 'meta'] as const
export type DictationProvider = (typeof DICTATION_PROVIDERS)[number]

/** Every provider that may turn the microphone into text with the person's key. */
export type SpeechToText = VoiceProvider | 'deepgram'
export type DictationKey = SavedKey<SpeechToText>

/** The optional part of the offer with the added providers; an older server sends none. */
export type DictationOffer = { providers: DictationProvider[]; museTerms?: number }

/** The version of the notice about Meta whose text this app shows; only this one is accepted. */
export const MUSE_TERMS_VERSION = 2

const positive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0

/**
 * Reads the added providers. A name this app does not know is dropped, and Muse stays out unless
 * the server also asks for its notice, so a newer server never reaches Meta without it.
 */
export function parseDictationOffer(value: unknown): DictationOffer | undefined {
  const offer = value as { providers?: unknown; museTerms?: unknown } | null

  if (!offer || typeof offer !== 'object' || !Array.isArray(offer.providers)) return undefined
  const named = offer.providers as unknown[]
  const museTerms = positive(offer.museTerms) ? offer.museTerms : undefined
  const providers = DICTATION_PROVIDERS.filter(
    (provider) => named.includes(provider) && (provider !== 'meta' || museTerms !== undefined),
  )

  if (!providers.length) return undefined

  return { providers, ...(providers.includes('meta') ? { museTerms } : {}) }
}

/** The providers the microphone can use here: the first ones, then the added ones. */
export function dictationChoices(voice: VoiceCapabilities | null | undefined): SpeechToText[] {
  if (!voice) return []
  const added = (voice.dictation?.providers ?? []).filter(
    (provider) => !voice.stt.some((first) => first === provider),
  )

  return [...voice.stt, ...added]
}

/**
 * Whether Muse's notice can be accepted from this app: a newer one asks to update the app, and an
 * older one (whose acceptance never counts) asks to update the server.
 */
export function museTermsStep(terms: { version: number; accepted: boolean }) {
  if (terms.version > MUSE_TERMS_VERSION) return 'upgrade'
  if (terms.version < MUSE_TERMS_VERSION) return 'server'

  return terms.accepted ? 'ready' : 'ask'
}

/** Meta's notice, as the server answers it. */
export function parseMuseTerms(value: unknown): { version: number; accepted: boolean } {
  const terms = value as { version?: unknown; accepted?: unknown } | null

  if (!positive(terms?.version)) throw new Error('Unexpected Muse terms answer')

  return { version: terms.version, accepted: terms.accepted === true }
}
