// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The supported languages, kept apart from the translations so the main process
// can read them without loading every locale file.

import plainEnglish from '../mexerica/plain-text/en.json' with { type: 'json' }

export const LOCALES = [
  { code: 'en', name: 'English (United States)' },
  { code: 'zh-TW', name: '繁體中文 (Taiwan)' },
  { code: 'zh-CN', name: '简体中文 (China)' },
  { code: 'ja', name: '日本語 (Japan)' },
  { code: 'ko', name: '한국어 (South Korea)' },
  { code: 'th', name: 'ไทย (Thailand)' },
  { code: 'id', name: 'Bahasa Indonesia (Indonesia)' },
  { code: 'es', name: 'Español (Spain)' },
  { code: 'es-AR', name: 'Español (Argentina)' },
  { code: 'pt-BR', name: 'Português (Brazil)' },
  { code: 'pt-PT', name: 'Português (Portugal)' },
  { code: 'fr', name: 'Français (France)' },
  { code: 'hi', name: 'हिन्दी (India)' },
  { code: 'it', name: 'Italiano (Italy)' },
  { code: 'bn', name: 'বাংলা (Bangladesh)' },
  { code: 'ru', name: 'Русский (Russia)' },
  { code: 'ur', name: 'اردو (Pakistan)' },
  { code: 'gn', name: "Avañe'ẽ (Paraguay)" },
  { code: 'de', name: 'Deutsch (Germany)' },
  { code: 'pl', name: 'Polski (Poland)' },
  { code: 'uk', name: 'Українська (Ukraine)' },
] as const

export type Locale = (typeof LOCALES)[number]['code']

const RTL_LOCALES: ReadonlySet<Locale> = new Set(['ur'])

/** Returns true for right-to-left locales (currently Urdu). */
export function isRtlLocale(code: Locale): boolean {
  return RTL_LOCALES.has(code)
}

/** Maps a BCP 47 tag (e.g. from navigator.languages) to a supported locale. */
export function matchLocale(tag: string): Locale | undefined {
  const lower = tag
    .trim()
    .toLowerCase()
    .replace(/[.@].*$/, '')
    .replaceAll('_', '-')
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
