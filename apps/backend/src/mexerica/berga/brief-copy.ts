// The BERGA brief's words in the person's language and clock. The texts live in brief-copy.json;
// a language or a text missing there fails the test, never the person.
import { normalizeLanguage } from '@/mexerica/error-copy'

import copyJson from './brief-copy.json'

import type { SupportedLanguage } from '@/mexerica/error-copy'

export type BriefTextKey = keyof (typeof copyJson)['en']
type Entry = string | Partial<Record<Intl.LDMLPluralRule, string>>

/** How the app shows times; absent from an app that does not say, which gets its language's way. */
export type BriefClock = '12h' | '24h'

export type BriefWords = {
  /** The text in the person's language; `n` picks the singular or the plural. */
  say: (key: BriefTextKey, values?: Record<string, string | number>) => string
  time: (at: Date, timeZone: string) => string
  dateTime: (at: Date, timeZone: string) => string
  list: (values: readonly number[]) => string
}

const COPY: Record<SupportedLanguage, Record<BriefTextKey, Entry>> = copyJson

/** Guarani has no rules of its own in the runtime: it follows Paraguay's Spanish. */
const formatLocale = (language: SupportedLanguage) => (language === 'gn' ? 'es-PY' : language)

/** What the app says in the address: `?lang=de&clock=24h`. An older app says nothing. */
export function briefView(query: Partial<Record<string, string>>): {
  language: SupportedLanguage | null
  clock?: BriefClock
} {
  const { lang, clock } = query

  return {
    language: normalizeLanguage(lang),
    ...(clock === '12h' || clock === '24h' ? { clock } : {}),
  }
}

export function briefWords(language: SupportedLanguage, clock?: BriefClock): BriefWords {
  const locale = formatLocale(language)
  const plural = new Intl.PluralRules(locale)
  const number = new Intl.NumberFormat(locale)

  return {
    say(key, values = {}) {
      const entry = COPY[language][key]
      const text =
        typeof entry === 'string'
          ? entry
          : (entry[plural.select(Number(values.n))] ?? entry.other ?? '')

      return text.replace(/\{(\w+)\}/gu, (whole, name: string) => {
        const value = values[name]

        return typeof value === 'number' ? number.format(value) : (value ?? whole)
      })
    },
    time: (at, timeZone) =>
      new Intl.DateTimeFormat(locale, {
        timeZone,
        hour: 'numeric',
        minute: '2-digit',
        ...(clock ? { hourCycle: clock === '12h' ? 'h12' : 'h23' } : {}),
      }).format(at),
    dateTime: (at, timeZone) =>
      new Intl.DateTimeFormat(locale, {
        timeZone,
        dateStyle: 'medium',
        timeStyle: 'short',
        ...(clock ? { hourCycle: clock === '12h' ? 'h12' : 'h23' } : {}),
      }).format(at),
    list: (values) => new Intl.ListFormat(locale).format(values.map((n) => number.format(n))),
  }
}
