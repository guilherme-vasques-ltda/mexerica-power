import { bool, boundedInt, optional } from './env'

const MiB = 1024 * 1024

/**
 * Transcription of the audio and video a bot receives on WhatsApp (MEP-191). Off unless set; the
 * apps read the offer in the WhatsApp capabilities before showing anything. No quota or price
 * lives here: both come only from the operator's environment or the database, and a server
 * without the operator's key never offers the managed service.
 */
export type MexericaTranscriptionSettings = {
  enabled: boolean
  /** The operator's own provider key. Without it, only a person's own key transcribes. */
  managedKey: string | undefined
  /** Minutes per person per month the managed service gives without a quota record. */
  freeMinutes: number
  /** Price per extra hour the operator charges; absent means "buy more" is not offered. */
  overageUsdPerHour: number | null
  /** The longest file transcribed, checked before anything is downloaded. */
  maxFileMinutes: number
  /** The largest file transcribed, checked before anything is downloaded. */
  maxFileBytes: number
  /** Managed minutes in a month past which the operator is warned; absent means never. */
  alertMinutes: number | null
  /** The provider's API; only a test double replaces it. */
  apiUrl: string
}

function price(key: string, raw: string | undefined): number | null {
  if (!raw?.trim()) return null
  const value = Number(raw.trim())

  if (!Number.isFinite(value) || value <= 0 || value > 1000) {
    throw new TypeError(`${key} must be a positive number up to 1000`)
  }

  return value
}

const PROVIDER_API = 'https://api.mamutecloud.com'

/**
 * The provider's origin. Another address is only for a test double: production always talks to
 * the provider over TLS, so a stray setting can never send keys or media elsewhere.
 */
function apiUrl(raw: string | undefined, production: boolean): string {
  if (!raw || production) return PROVIDER_API
  let url: URL

  try {
    url = new URL(raw)
  } catch {
    throw new TypeError('MEXERICA_TRANSCRIPTION_API_URL must be an http(s) URL')
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new TypeError('MEXERICA_TRANSCRIPTION_API_URL must be an http(s) URL')
  }

  return url.origin
}

/** A whole number of minutes or hours; the error names the setting, never the value typed. */
function count(key: string, raw: string | undefined, fallback: number, max: number): number {
  const text = raw?.trim()

  if (!text) return fallback
  if (!/^\d{1,9}$/.test(text) || Number(text) > max) {
    throw new TypeError(`${key} must be a whole number from 0 to ${String(max)}`)
  }

  return Number(text)
}

export function mexericaTranscriptionConfig(): MexericaTranscriptionSettings {
  const enabled = bool('MEXERICA_TRANSCRIPTION', false)
  const managedKey = enabled ? optional('MEXERICA_TRANSCRIPTION_MANAGED_KEY')?.trim() : undefined

  return {
    enabled,
    managedKey: managedKey === '' ? undefined : managedKey,
    freeMinutes: count(
      'MEXERICA_TRANSCRIPTION_FREE_MINUTES',
      optional('MEXERICA_TRANSCRIPTION_FREE_MINUTES'),
      0,
      1_000_000,
    ),
    overageUsdPerHour: managedKey
      ? price(
          'MEXERICA_TRANSCRIPTION_OVERAGE_USD_PER_HOUR',
          optional('MEXERICA_TRANSCRIPTION_OVERAGE_USD_PER_HOUR'),
        )
      : null,
    maxFileMinutes: boundedInt('MEXERICA_TRANSCRIPTION_MAX_FILE_MINUTES', 60, { min: 1, max: 360 }),
    maxFileBytes:
      boundedInt('MEXERICA_TRANSCRIPTION_MAX_FILE_MB', 100, { min: 1, max: 2048 }) * MiB,
    alertMinutes: optional('MEXERICA_TRANSCRIPTION_ALERT_HOURS')
      ? Math.max(
          1,
          count(
            'MEXERICA_TRANSCRIPTION_ALERT_HOURS',
            optional('MEXERICA_TRANSCRIPTION_ALERT_HOURS'),
            1,
            10_000_000,
          ),
        ) * 60
      : null,
    apiUrl: apiUrl(
      optional('MEXERICA_TRANSCRIPTION_API_URL')?.trim(),
      optional('NODE_ENV') === 'production',
    ),
  }
}
