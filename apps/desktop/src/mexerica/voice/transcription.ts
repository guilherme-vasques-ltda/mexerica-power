import { TRANSCRIPTION_PATH, voiceOriginIsSafe } from './contract.ts'

export { TRANSCRIPTION_PATH }

export const TRANSCRIPTION_PROVIDERS = ['mamute', 'deepgram'] as const
export type TranscriptionProvider = (typeof TRANSCRIPTION_PROVIDERS)[number]

/** Where media comes from: WhatsApp messages, files in a chat, and meetings. */
export const TRANSCRIPTION_SOURCES = ['whatsapp', 'files', 'meetings'] as const
export type TranscriptionSource = (typeof TRANSCRIPTION_SOURCES)[number]

/** The providers a person may pick and the sources each switch covers. */
export type TranscriptionChoiceOffer = {
  providers: TranscriptionProvider[]
  sources: TranscriptionSource[]
}

/** What the server offers for audio and video transcription. Null hides the whole section. */
export type TranscriptionCapabilities = {
  version: 1
  /** The person can save their own provider key. */
  personalKey: boolean
  /** The server transcribes with its own key, within a monthly allowance. */
  managed: boolean
  /** More than the allowance can be bought. */
  overage: boolean
  /** Absent on an older server: the app shows today's settings, with no provider to pick. */
  choice?: TranscriptionChoiceOffer
}

export type TranslationUsage = {
  month: string
  usedChars: number
  reservedChars: number
  limitChars: number
  exceeded: boolean
}

export type TranscriptionUsage = {
  month: string
  usedMinutes: number
  reservedMinutes: number
  limitMinutes: number
  exceeded: boolean
  /** Absent on an older server or with translation off. */
  translation?: TranslationUsage
}

/**
 * Reads the server's offer. Version 1 only; an offer with neither the person's own key nor the
 * managed service has nothing to show. A personal key is never sent over plain HTTP, so on such a
 * server it is not offered here.
 */
export function parseTranscriptionCapabilities(
  value: unknown,
  api: string,
): TranscriptionCapabilities | null {
  const offer = (value as { transcription?: Record<string, unknown> } | null)?.transcription

  if (!offer || typeof offer !== 'object' || offer.version !== 1) return null
  const personalKey = offer.personalKey === true && voiceOriginIsSafe(api)
  const managed = offer.managed === true

  if (!personalKey && !managed) return null

  const choice = parseChoice(offer.choice, personalKey, managed)

  return {
    version: 1,
    personalKey,
    managed,
    overage: managed && offer.overage === true,
    ...(choice && { choice }),
  }
}

const listOf = (value: unknown) => (Array.isArray(value) ? (value as unknown[]) : [])

/**
 * The provider choice, version 1 only. Names this app does not know are left out, and Deepgram,
 * which works only with the person's own key, only where that key can be saved.
 */
function parseChoice(
  value: unknown,
  personalKey: boolean,
  managed: boolean,
): TranscriptionChoiceOffer | undefined {
  const choice = value as { version?: unknown; providers?: unknown; sources?: unknown } | null

  if (!choice || typeof choice !== 'object' || choice.version !== 1) return undefined
  const offered = listOf(choice.providers)
  const providers = TRANSCRIPTION_PROVIDERS.filter(
    (name) =>
      offered.includes(name) && (name === 'deepgram' ? personalKey : personalKey || managed),
  )
  const sources = TRANSCRIPTION_SOURCES.filter((name) => listOf(choice.sources).includes(name))

  return providers.length > 0 ? { providers, sources } : undefined
}

/**
 * An older server answers 404 or `{}`, and an unknown answer also hides the section. A server error
 * throws instead, so it is asked again rather than remembered as no transcription.
 */
export function transcriptionFromResponse(
  status: number,
  text: string,
  api: string,
): TranscriptionCapabilities | null {
  if (status >= 500) throw new Error(`transcription capabilities: ${status}`)
  if (status < 200 || status > 299) return null
  try {
    return parseTranscriptionCapabilities(JSON.parse(text), api)
  } catch {
    return null
  }
}

const minutes = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined

/** The managed minutes of this month; `{}`, a server without the managed service, is null. */
export function parseTranscriptionUsage(value: unknown): TranscriptionUsage | null {
  const usage = (value as { usage?: Record<string, unknown> } | null)?.usage

  if (!usage || typeof usage !== 'object') return null
  const usedMinutes = minutes(usage.usedMinutes)
  const reservedMinutes = minutes(usage.reservedMinutes)
  const limitMinutes = minutes(usage.limitMinutes)

  if (
    typeof usage.month !== 'string' ||
    usedMinutes === undefined ||
    reservedMinutes === undefined ||
    limitMinutes === undefined
  ) {
    return null
  }

  const translation = parseTranslationUsage((value as { translation?: unknown }).translation)

  return {
    month: usage.month,
    usedMinutes,
    reservedMinutes,
    limitMinutes,
    exceeded: usage.code === 'transcription_quota_exceeded',
    ...(translation && { translation }),
  }
}

/** The translated characters of this month; anything malformed is left out. */
function parseTranslationUsage(value: unknown): TranslationUsage | null {
  if (!value || typeof value !== 'object') return null
  const chars = value as Record<string, unknown>
  const usedChars = minutes(chars.usedChars)
  const reservedChars = minutes(chars.reservedChars)
  const limitChars = minutes(chars.limitChars)

  if (
    typeof chars.month !== 'string' ||
    usedChars === undefined ||
    reservedChars === undefined ||
    limitChars === undefined
  ) {
    return null
  }

  return {
    month: chars.month,
    usedChars,
    reservedChars,
    limitChars,
    exceeded: chars.code === 'translation_quota_exceeded',
  }
}

/** A person's transcription choice, as the server keeps it (MEP-944). */
export type TranscriptionPreference = {
  /** As saved: a provider this app does not know is shown as no pick, never swapped. */
  provider: string
  sources: Record<TranscriptionSource, boolean>
}

export type TranscriptionChoiceState = {
  preference: TranscriptionPreference
  /** The providers this server lets the person pick. */
  providers: TranscriptionProvider[]
}

/** One change: a provider, some sources, or both. */
export type TranscriptionPreferenceChange = {
  provider?: TranscriptionProvider
  sources?: Partial<Record<TranscriptionSource, boolean>>
}

const isProvider = (value: unknown): value is TranscriptionProvider =>
  (TRANSCRIPTION_PROVIDERS as readonly unknown[]).includes(value)

/** The server's answer; anything malformed is null, so nothing is shown as saved. */
export function parseTranscriptionPreference(value: unknown): TranscriptionChoiceState | null {
  const answer = value as { preference?: Record<string, unknown>; providers?: unknown } | null
  const preference = answer?.preference
  const sources = preference?.sources as Record<string, unknown> | undefined

  if (!preference || typeof preference.provider !== 'string' || !sources) return null
  if (TRANSCRIPTION_SOURCES.some((name) => typeof sources[name] !== 'boolean')) return null

  return {
    preference: {
      provider: preference.provider,
      sources: {
        whatsapp: sources.whatsapp as boolean,
        files: sources.files as boolean,
        meetings: sources.meetings as boolean,
      },
    },
    providers: Array.isArray(answer.providers)
      ? TRANSCRIPTION_PROVIDERS.filter((name) => (answer.providers as unknown[]).includes(name))
      : [],
  }
}

/** Only a known provider and known sources with true or false leave the window; else null. */
export function transcriptionPreferenceChange(
  value: unknown,
): TranscriptionPreferenceChange | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { provider, sources, ...rest } = value as Record<string, unknown>

  if (Object.keys(rest).length > 0) return null
  if (provider !== undefined && !isProvider(provider)) return null
  if (sources === undefined) return provider === undefined ? null : { provider }
  if (!sources || typeof sources !== 'object' || Array.isArray(sources)) return null
  const entries = Object.entries(sources)

  if (
    entries.some(
      ([name, on]) =>
        !(TRANSCRIPTION_SOURCES as readonly string[]).includes(name) || typeof on !== 'boolean',
    )
  )
    return null

  return {
    ...(provider !== undefined && { provider }),
    sources: Object.fromEntries(entries) as Partial<Record<TranscriptionSource, boolean>>,
  }
}

/** The provider a key or save goes to; none named is Mamute, as an older window sends. */
export function transcriptionProviderOf(value: unknown): TranscriptionProvider {
  if (value === undefined) return 'mamute'
  if (!isProvider(value)) throw new Error('Unknown transcription provider')

  return value
}
