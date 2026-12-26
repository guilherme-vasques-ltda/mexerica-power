// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

// User-facing copy for server errors, in every language the apps ship
// (MEP-402). The stable error code is the contract: apps map the code to
// their own catalog when they can, and this server-side copy is the fallback
// for anyone reading `error.message` — older app versions included, which
// keep working because the code and the shape never change. The wording
// itself lives in error-copy.json so it stays reviewable as data.
//
// pt-BR follows the glossary in the MEP-400 iOS audit handoff: "equipe" for
// team, "computador" for computer, no "turno" for a turn's reply.

import errorCopyJson from '@/mexerica/error-copy.json'

export const SUPPORTED_LANGUAGES = [
  'en',
  'pt-BR',
  'pt-PT',
  'es',
  'es-AR',
  'fr',
  'it',
  'de',
  'pl',
  'ru',
  'uk',
  'hi',
  'bn',
  'ur',
  'gn',
  'id',
  'ja',
  'ko',
  'th',
  'zh-Hans',
  'zh-Hant',
] as const

export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number]

const LANGUAGE_BY_TAG: Record<string, SupportedLanguage> = {
  en: 'en',
  pt: 'pt-BR',
  es: 'es',
  fr: 'fr',
  it: 'it',
  de: 'de',
  pl: 'pl',
  ru: 'ru',
  uk: 'uk',
  hi: 'hi',
  bn: 'bn',
  ur: 'ur',
  gn: 'gn',
  id: 'id',
  in: 'id',
  ja: 'ja',
  ko: 'ko',
  th: 'th',
  zh: 'zh-Hans',
}

const RTL_LANGUAGES = new Set<string>(['ur'])

/** True when a BCP-47-ish tag or supported language is right-to-left. */
export function isRtlLanguage(tag: string | null | undefined): boolean {
  if (!tag) return false
  const primary = tag.trim().toLowerCase().split(/[-_]/)[0] ?? ''

  return RTL_LANGUAGES.has(primary)
}

/** One BCP-47-ish tag ("pt-BR", "pt-PT", "es-AR", "zh-TW", "ur-PK") to a shipped language. */
export function normalizeLanguage(tag: string | null | undefined): SupportedLanguage | null {
  if (!tag) return null
  const value = tag.trim().toLowerCase().split(/[.@]/, 1).join('')

  if (!value) return null
  const parts = value.split(/[-_]/)
  const primary = parts[0] ?? ''
  const subtags = parts.slice(1)

  if (value.startsWith('zh-hant') || subtags.some((p) => p === 'tw' || p === 'hk' || p === 'mo'))
    return 'zh-Hant'
  if (primary === 'pt') return subtags.includes('pt') ? 'pt-PT' : 'pt-BR'
  if (primary === 'es') return subtags.includes('ar') ? 'es-AR' : 'es'
  if (primary === 'zh') return 'zh-Hans'

  return LANGUAGE_BY_TAG[primary] ?? null
}

/** Best shipped language for an Accept-Language header, or null when none fits. */
export function languageFromAcceptLanguage(
  header: string | null | undefined,
): SupportedLanguage | null {
  if (!header) return null
  const ranked = header
    .split(',')
    .map((part, index) => {
      const [tag, ...params] = part.trim().split(';')
      const quality = params.map((param) => param.trim()).find((param) => param.startsWith('q='))
      const weight = quality ? Number(quality.slice(2)) : 1

      return { tag: tag ?? '', weight: Number.isFinite(weight) ? weight : 0, index }
    })
    .filter((entry) => entry.tag && entry.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.index - b.index)

  for (const { tag } of ranked) {
    const language = normalizeLanguage(tag)

    if (language) return language
  }

  return null
}

/**
 * The language a request's answers are written in: the account's saved
 * language when the caller is signed in, else the client-sent locale
 * (X-Atlas-Locale, then Accept-Language), else English.
 */
export function resolveLanguage(input: {
  accountLanguage?: string | null
  acceptLanguage?: string | null
  atlasLocale?: string | null
}): SupportedLanguage {
  return (
    normalizeLanguage(input.accountLanguage) ??
    normalizeLanguage(input.atlasLocale) ??
    languageFromAcceptLanguage(input.acceptLanguage) ??
    'en'
  )
}

type Copy = Record<SupportedLanguage, string>

// `any` entries are applied by code alone (the message varies per throw site
// but the meaning does not); the rest only when the original matches the
// English canonical, so parametrized messages keep their detail in English
// instead of being silently replaced by a generic translation.
export type ErrorCopy = ({ match: 'any' } | { match: 'exact' }) & Copy

const catalog = errorCopyJson as {
  codes: Record<string, ErrorCopy>
  forbiddenRoles: Copy
}

export const ERROR_COPY: Record<string, ErrorCopy> = catalog.codes

/**
 * The message to send for `code`: the localized copy when the catalog covers
 * this exact message (or the code is marked `any`), else the original
 * message untouched so older clients and parametrized detail keep working.
 */
export function localizedErrorMessage(
  code: string,
  original: string,
  language: SupportedLanguage,
): string {
  if (code === 'forbidden' && original.startsWith('Requires one of: ')) {
    return catalog.forbiddenRoles[language].replace(
      '{roles}',
      original.slice('Requires one of: '.length),
    )
  }
  const googleClient =
    (code === 'credential_key_mismatch' || code === 'credential_envelope_unsupported') &&
    original.includes('Google OAuth client secret')
  const entry = ERROR_COPY[googleClient ? 'google_oauth_client_unreadable' : code]

  if (!entry) return original
  if (entry.match === 'exact' && original !== entry.en) return original

  return entry[language]
}

const ENV_VARIABLE_NAME = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/

/**
 * A server-side failure never shows the person the name of a setting. When the
 * message of a 5xx names one (an environment variable), the generic
 * "not set up on this server" copy goes out instead; the stable code is
 * unchanged and the original text stays in the server log.
 */
export function withoutEnvNames(
  status: number,
  code: string,
  message: string,
  language: SupportedLanguage,
): string {
  if (status < 500 || ERROR_COPY[code] || !ENV_VARIABLE_NAME.test(message)) return message

  return localizedErrorMessage('server_not_configured', message, language)
}
