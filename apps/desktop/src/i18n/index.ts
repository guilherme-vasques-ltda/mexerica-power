// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { readLocalStorage, writeLocalStorage } from '../app/localStorage.ts'
import { brandText } from '../mexerica/brand.ts'
import { translateEngineNameWith } from '../mexerica/engine/builtInName.ts'

import { englishText, fillText, isRtlLocale, LOCALES, matchLocale } from './languages.ts'

import type { Locale } from './languages.ts'

/**
 * UI text is written in English and the English string is the key. A locale
 * maps it to a translation; anything missing falls back to the English text,
 * so untranslated screens still work.
 */
export type Messages = Record<string, string>

export { isRtlLocale, LOCALES, matchLocale } from './languages.ts'
export type { Locale } from './languages.ts'

type Loader = () => Promise<{ default: Messages }>

// One chunk per language: only the active locale is loaded at startup (0 KB for English).
const loaders: Record<Exclude<Locale, 'en'>, Loader> = {
  'zh-TW': () => import('./loaders/zh-TW.ts'),
  'zh-CN': () => import('./loaders/zh-CN.ts'),
  ja: () => import('./loaders/ja.ts'),
  ko: () => import('./loaders/ko.ts'),
  th: () => import('./loaders/th.ts'),
  id: () => import('./loaders/id.ts'),
  es: () => import('./loaders/es.ts'),
  'es-AR': () => import('./loaders/es-AR.ts'),
  'pt-BR': () => import('./loaders/pt-BR.ts'),
  'pt-PT': () => import('./loaders/pt-PT.ts'),
  fr: () => import('./loaders/fr.ts'),
  hi: () => import('./loaders/hi.ts'),
  it: () => import('./loaders/it.ts'),
  bn: () => import('./loaders/bn.ts'),
  ru: () => import('./loaders/ru.ts'),
  ur: () => import('./loaders/ur.ts'),
  gn: () => import('./loaders/gn.ts'),
  de: () => import('./loaders/de.ts'),
  pl: () => import('./loaders/pl.ts'),
  uk: () => import('./loaders/uk.ts'),
}

const KEY = 'nuphos.locale'

function detectLocale(): Locale {
  const saved = readLocalStorage(KEY)

  if (saved && LOCALES.some((l) => l.code === saved)) return saved as Locale
  // Node also defines navigator; keep tests deterministic in English.
  const preferred = typeof window === 'undefined' ? [] : navigator.languages

  for (const tag of preferred) {
    const match = matchLocale(tag)

    if (match) return match
  }

  return 'en'
}

export const locale: Locale = detectLocale()

if (typeof document !== 'undefined') {
  document.documentElement.lang = locale
  document.documentElement.dir = isRtlLocale(locale) ? 'rtl' : 'ltr'
}

async function loadMessages(code: Locale): Promise<Messages> {
  if (code === 'en') return {}
  try {
    return (await loaders[code]()).default
  } catch (err) {
    console.warn('[i18n] could not load the language', code, err)

    return {}
  }
}

const activeMessages: Messages = await loadMessages(locale)

export async function textInLocale(text: string, language: Locale): Promise<string> {
  const messages = language === locale ? activeMessages : await loadMessages(language)

  return brandText(messages[text] ?? englishText(text))
}

// Shown text back to the English an English user would see, so error reports
// match across locales.
const sources = new Map<string, string>()

export function sourceText(shown: string): string {
  return sources.get(shown) ?? shown
}

/**
 * Translates English UI text; `{name}` placeholders are filled from `vars`. A
 * `|context` suffix tells apart the same English word used two ways (the
 * button "Open" vs. a pull request's "Open|state") and is never shown.
 */
export function t(text: string, vars?: Record<string, string | number>): string {
  // The brand name goes into the text before `vars`, so what a person typed is never rewritten.
  const english = brandText(englishText(text))
  const fill = (s: string, map?: (v: string) => string) => fillText(s, vars, map)

  if (locale === 'en') return fill(english)
  const out = fill(brandText(activeMessages[text] ?? english))

  // A Map keeps insertion order, so the first key is the oldest.
  if (sources.size >= 5000) sources.delete(sources.keys().next().value!)
  // A value that is itself translated text goes back to English too.
  sources.set(out, fill(english, sourceText))

  return out
}

translateEngineNameWith(t)

/** Text is read once at startup, so switching reloads every open window. */
export function setLocale(next: Locale) {
  writeLocalStorage(KEY, next)
  window.location.reload()
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === KEY) window.location.reload()
  })
}
