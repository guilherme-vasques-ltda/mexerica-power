import { TRANSCRIPTION_PATH, voiceOriginIsSafe } from './contract.ts'

export { TRANSCRIPTION_PATH }

export const TRANSCRIPTION_PROVIDERS = ['mamute'] as const
export type TranscriptionProvider = (typeof TRANSCRIPTION_PROVIDERS)[number]

/** What the server offers for audio and video transcription. Null hides the whole section. */
export type TranscriptionCapabilities = {
  version: 1
  /** The person can save their own provider key. */
  personalKey: boolean
  /** The server transcribes with its own key, within a monthly allowance. */
  managed: boolean
  /** More than the allowance can be bought. */
  overage: boolean
}

export type TranscriptionUsage = {
  month: string
  usedMinutes: number
  reservedMinutes: number
  limitMinutes: number
  exceeded: boolean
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

  return { version: 1, personalKey, managed, overage: managed && offer.overage === true }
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

  return {
    month: usage.month,
    usedMinutes,
    reservedMinutes,
    limitMinutes,
    exceeded: usage.code === 'transcription_quota_exceeded',
  }
}
