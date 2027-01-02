import { isRtlLocale, matchLocale } from '../../src/i18n/languages.ts'
import { latin } from './skyberga-chrome-copy-latin.ts'
import { world } from './skyberga-chrome-copy-world.ts'
import type { Locale } from '../../src/i18n/languages.ts'

const keys = [
  'title',
  'allow',
  'scope',
  'selected',
  'all',
  'sites',
  'add',
  'help',
  'ends',
  'private',
  'frame',
  'continue',
  'later',
  'failed',
  'intro',
  'settings',
] as const

type Texts<K extends readonly string[]> = { readonly [I in keyof K]: string }
type Row = Texts<typeof keys>

const copy = { ...latin, ...world } as const satisfies Record<Locale, Row>

export function chromePageCopy(language: string) {
  const locale = matchLocale(language) ?? 'en'

  return {
    lang: locale,
    dir: isRtlLocale(locale) ? 'rtl' : 'ltr',
    ...Object.fromEntries(keys.map((key, i) => [key, copy[locale][i]])),
  } as { lang: Locale; dir: 'rtl' | 'ltr' } & Record<(typeof keys)[number], string>
}
