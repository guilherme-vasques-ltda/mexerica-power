// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The supported languages, kept apart from the translations so the main process
// can read them without loading every locale file.

import plainEnglish from '../mexerica/plain-text/en.json' with { type: 'json' }

export const LOCALES = [
  { code: 'en', name: 'English' },
  { code: 'zh-TW', name: '繁體中文' },
  { code: 'zh-CN', name: '简体中文' },
  { code: 'ja', name: '日本語' },
  { code: 'ko', name: '한국어' },
  { code: 'th', name: 'ไทย' },
  { code: 'id', name: 'Bahasa Indonesia' },
  { code: 'es', name: 'Español' },
  { code: 'es-AR', name: 'Español (Argentina)' },
  { code: 'pt-BR', name: 'Português (Brasil)' },
  { code: 'pt-PT', name: 'Português (Portugal)' },
  { code: 'fr', name: 'Français' },
  { code: 'hi', name: 'हिन्दी' },
  { code: 'it', name: 'Italiano' },
  { code: 'bn', name: 'বাংলা' },
  { code: 'ru', name: 'Русский' },
  { code: 'ur', name: 'اردو' },
  { code: 'gn', name: "Avañe'ẽ" },
  { code: 'de', name: 'Deutsch' },
  { code: 'pl', name: 'Polski' },
  { code: 'uk', name: 'Українська' },
] as const

export type Locale = (typeof LOCALES)[number]['code']

const RTL_LOCALES: ReadonlySet<Locale> = new Set(['ur'])

/** Returns true for right-to-left locales (currently Urdu). */
export function isRtlLocale(code: Locale): boolean {
  return RTL_LOCALES.has(code)
}

/** Maps a BCP 47 tag (e.g. from navigator.languages) to a supported locale. */
export function matchLocale(tag: string): Locale | undefined {
  const lower = tag.trim().toLowerCase().replace(/[.@].*$/, '').replaceAll('_', '-')
  const parts = lower.split('-')
  const base = parts[0]

  if (base === 'zh') {
    return /-(tw|hk|mo|hant)\b/.test(lower) ? 'zh-TW' : 'zh-CN'
  }

  if (base === 'pt') {
    return parts.slice(1).includes('pt') ? 'pt-PT' : 'pt-BR'
  }

  if (base === 'es') {
    return parts.slice(1).includes('ar') ? 'es-AR' : 'es'
  }

  if (base === 'in') return 'id'

  return LOCALES.find((l) => l.code === base)?.code
}

const plain: Record<string, string> = plainEnglish

/**
 * The English text of a key: a `|context` suffix only tells keys apart, and a
 * plain-language rewrite of upstream text wins over the key (DESIGN.md 7.3).
 */
export const englishText = (text: string) => plain[text] ?? text.replace(/\|\w+$/, '')

/** Fills `{name}` placeholders from `vars`, each value passed through `map`. */
export function fillText(
  text: string,
  vars?: Record<string, string | number>,
  map = (value: string) => value,
): string {
  return vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => map(String(vars[k] ?? m))) : text
}
