import { bool, optional } from './env'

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
  /**
   * The hosts the provider's signed upload links may point to. Empty means no media is ever sent:
   * the server checks each link against this list before the bridge may PUT anything.
   */
  uploadHosts: string[]
  /**
   * The token the commercial server reads the ledger of managed minutes with, only beside the
   * managed key. Without it, the ledger is never served.
   */
  ledgerToken?: string
  /** Translation (MEP-191 T7): present only when it and transcription are both on. */
  translation?: MexericaTranslationSettings
}

/** Translation with the same provider key, paid by a person's own key or the operator's. */
export type MexericaTranslationSettings = {
  /** Billed characters per person per month the managed service gives without a quota record. */
  freeChars: number
  /** Price per million extra characters; absent means "buy more" is not offered. */
  overageUsdPerMChars: number | null
  /** The longest text or WebVTT one request may send. */
  maxChars: number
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
 * The provider's origin. Another address is only for a test double under NODE_ENV=test: every
 * other server talks to the provider over TLS, so a stray setting never sends keys or media
 * elsewhere.
 */
function apiUrl(raw: string | undefined, test: boolean): string {
  if (!raw || !test) return PROVIDER_API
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

const HOST =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/

/** Exact host names, comma separated; the error names the setting, never the value typed. */
function hosts(key: string, raw: string | undefined): string[] {
  const list = (raw ?? '')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean)

  if (list.length > 10 || list.some((host) => !HOST.test(host))) {
    throw new TypeError(`${key} must be up to 10 host names, comma separated`)
  }

  return [...new Set(list)]
}

/** A whole number of minutes or hours; the error names the setting, never the value typed. */
function count(
  key: string,
  raw: string | undefined,
  fallback: number,
  { min, max }: { min: number; max: number },
): number {
  const text = raw?.trim()

  if (!text) return fallback
  if (!/^\d{1,9}$/.test(text) || Number(text) < min || Number(text) > max) {
    throw new TypeError(`${key} must be a whole number from ${String(min)} to ${String(max)}`)
  }

  return Number(text)
}

export function mexericaTranscriptionConfig(): MexericaTranscriptionSettings {
  const enabled = bool('MEXERICA_TRANSCRIPTION', false)
  const managedKey = enabled ? optional('MEXERICA_TRANSCRIPTION_MANAGED_KEY')?.trim() : undefined
  const alertHours = optional('MEXERICA_TRANSCRIPTION_ALERT_HOURS')

  return {
    enabled,
    managedKey: managedKey === '' ? undefined : managedKey,
    freeMinutes: count(
      'MEXERICA_TRANSCRIPTION_FREE_MINUTES',
      optional('MEXERICA_TRANSCRIPTION_FREE_MINUTES'),
      0,
      { min: 0, max: 1_000_000 },
    ),
    overageUsdPerHour: managedKey
      ? price(
          'MEXERICA_TRANSCRIPTION_OVERAGE_USD_PER_HOUR',
          optional('MEXERICA_TRANSCRIPTION_OVERAGE_USD_PER_HOUR'),
        )
      : null,
    maxFileMinutes: count(
      'MEXERICA_TRANSCRIPTION_MAX_FILE_MINUTES',
      optional('MEXERICA_TRANSCRIPTION_MAX_FILE_MINUTES'),
      60,
      { min: 1, max: 360 },
    ),
    maxFileBytes:
      count(
        'MEXERICA_TRANSCRIPTION_MAX_FILE_MB',
        optional('MEXERICA_TRANSCRIPTION_MAX_FILE_MB'),
        100,
        {
          min: 1,
          max: 2048,
        },
      ) * MiB,
    alertMinutes: alertHours
      ? count('MEXERICA_TRANSCRIPTION_ALERT_HOURS', alertHours, 1, { min: 1, max: 10_000_000 }) * 60
      : null,
    apiUrl: apiUrl(
      optional('MEXERICA_TRANSCRIPTION_API_URL')?.trim(),
      optional('NODE_ENV') === 'test',
    ),
    uploadHosts: hosts(
      'MEXERICA_TRANSCRIPTION_UPLOAD_HOSTS',
      optional('MEXERICA_TRANSCRIPTION_UPLOAD_HOSTS'),
    ),
    ...(managedKey ? ledgerToken(optional('MEXERICA_TRANSCRIPTION_LEDGER_TOKEN')) : {}),
    ...(enabled && bool('MEXERICA_TRANSLATION', false)
      ? { translation: translationConfig(Boolean(managedKey)) }
      : {}),
  }
}

/** Read only beside transcription: it shares the provider key, the vault and the usage records. */
function translationConfig(managed: boolean): MexericaTranslationSettings {
  return {
    freeChars: count(
      'MEXERICA_TRANSLATION_FREE_CHARS',
      optional('MEXERICA_TRANSLATION_FREE_CHARS'),
      0,
      { min: 0, max: 1_000_000_000 },
    ),
    overageUsdPerMChars: managed
      ? price(
          'MEXERICA_TRANSLATION_OVERAGE_USD_PER_MCHARS',
          optional('MEXERICA_TRANSLATION_OVERAGE_USD_PER_MCHARS'),
        )
      : null,
    maxChars: count(
      'MEXERICA_TRANSLATION_MAX_CHARS',
      optional('MEXERICA_TRANSLATION_MAX_CHARS'),
      500_000,
      { min: 1, max: 1_000_000 },
    ),
  }
}

/** A long random secret; the error names the setting, never the value typed. */
function ledgerToken(raw: string | undefined): { ledgerToken?: string } {
  const token = raw?.trim()

  if (!token) return {}
  if (token.length < 32 || token.length > 512) {
    throw new TypeError('MEXERICA_TRANSCRIPTION_LEDGER_TOKEN must be 32 to 512 characters')
  }

  return { ledgerToken: token }
}
