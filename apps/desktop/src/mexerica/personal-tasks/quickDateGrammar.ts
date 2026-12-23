import { QUICK_DATE_WORDS } from './quickDateWords.ts'

import type { Locale } from '../../i18n/languages'

export type DayKind = 'near' | 'week' | 'short'
export type Grammar = ReturnType<typeof compile>

const DIGIT_ZEROS = [0x660, 0x6f0, 0x966, 0x9e6, 0xe50, 0xff10]
const LINK = String.raw`[\s,;@–—-]`
const grammars = new Map<Locale, Grammar>()

/** Lowercase, no Latin accents, plain digits and quotes; every index still fits the original. */
export function fold(text: string): string {
  let out = ''

  for (let index = 0; index < text.length; index += 1) {
    const unit = text.charAt(index)
    const code = text.charCodeAt(index)
    const zero = DIGIT_ZEROS.find((from) => code >= from && code < from + 10)
    const base = unit.normalize('NFD')

    if (zero !== undefined) out += String(code - zero)
    else if ('’ʼ‘`'.includes(unit)) out += "'"
    else if (unit === '：') out += ':'
    else if (unit === 'ł' || unit === 'Ł') out += 'l'
    else out += (/^[a-z]/iu.test(base) ? base : unit).toLowerCase().charAt(0)
  }

  return out
}

const split = (words = '') => words.split('|').filter(Boolean)
const literal = (word: string) =>
  fold(word)
    .replaceAll(/[.*+?^${}()[\]\\]/gu, String.raw`\$&`)
    .replaceAll(/[\s-]/gu, String.raw`[\s-]`)
const oneOf = (words: readonly string[]) =>
  words.length > 0 ? `(?:${[...words].sort((a, b) => b.length - a.length).join('|')})` : '(?!)'

function dayNames(locale: Locale) {
  const words = QUICK_DATE_WORDS[locale]
  const names = new Map<string, { kind: DayKind; value: number }>()
  const add = (kind: DayKind, value: number, forms: readonly string[]) => {
    for (const form of forms) {
      const name = fold(form)

      if (!names.has(name)) names.set(name, { kind, value })
    }
  }
  const near = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  const week = (value: number, weekday: 'long' | 'short') =>
    new Intl.DateTimeFormat(locale, { weekday, timeZone: 'UTC' })
      .format(Date.UTC(2023, 0, 1 + value))
      .replace(/\.$/u, '')
  const known = locale !== 'gn'

  for (const value of [0, 1, 2]) {
    const name = near.format(value, 'day')

    add('near', value, [
      ...split(words.near?.[value]),
      ...(known && !/\d/u.test(name) ? [name] : []),
    ])
  }
  for (let value = 0; value < 7; value += 1)
    add('week', value, [
      ...split(words.days?.split(',')[value]),
      ...(known ? [week(value, 'long')] : []),
    ])
  if (words.short !== null)
    for (let value = 0; value < 7; value += 1)
      add('short', value, [...split(words.short?.[value]), week(value, 'short')])

  return names
}

function compile(locale: Locale) {
  const words = QUICK_DATE_WORDS[locale]
  const from = words.glued ? '' : String.raw`(?<![\p{L}\p{M}\p{N}_])`
  const to = words.glued ? '' : String.raw`(?![\p{L}\p{M}\p{N}_])`
  const some = (list?: string) => oneOf(split(list).map(literal))
  const raw = (list?: string) => oneOf(split(list))
  const after = `(?:\\s?${some(words.after)})?`
  const names = dayNames(locale)
  const half = (name: string) =>
    `(?:(?<morning${name}>${some(words.morning)})|(?<afternoon${name}>${some(words.afternoon)})|(?<night${name}>${some(words.night)}))`
  const ampm = words.noAmPm ? '(?!)' : String.raw`(?<half>[ap])\.?m\b\.?`
  const months = Array.from({ length: 12 }, (_, month) =>
    literal(
      new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(
        Date.UTC(2023, month, 1),
      ),
    ),
  )
  const before = (list?: string) => new RegExp(`${from}${raw(list)}\\s*$`, 'u')
  const link = `(?:${LINK}|${from}${oneOf([words.on, words.at, words.after, 'de|da|do|of|la|el'].flatMap(split).map(literal))}${to})`

  return {
    names,
    day: new RegExp(
      `${from}(?<name>${oneOf([...names.keys()].map(literal))})\\.?${after}${to}`,
      'gu',
    ),
    hour: new RegExp(
      String.raw`(?:${from}${half('Before')}\s*)?(?<![\da-z:.,/+-])(?<h>\d{1,2})` +
        String.raw`(?:(?<sep>[:h.])(?<m>\d{2})(?:\s?(?:${raw(words.unit)}|${raw(words.softUnit)}))?|` +
        String.raw`\s?(?:(?<unit>${raw(words.unit)})|(?<soft>${raw(words.softUnit)}))(?:\s?(?<cjk>\d{1,2})[分분])?|(?=\s?[ap]\.?m\b))` +
        String.raw`(?:\s?${ampm})?(?:\s${half('After')})?${after}` +
        (words.glued ? String.raw`(?![\da-z/]|:\d)` : String.raw`(?![\p{L}\p{M}\p{N}/]|:\d)`),
      'gu',
    ),
    gap: new RegExp(`^${link}*$`, 'u'),
    on: before(split(words.on).map(literal).join('|')),
    at: before(split(words.at).map(literal).join('|')),
    notDay: new RegExp(`(?:\\d\\s*|${from}${raw(words.notDay)}\\s*)$`, 'u'),
    notHour: before(words.notHour),
    otherDate: new RegExp(
      String.raw`\d[/-]\d|\d\.\d{1,2}(?!\d)|${from}(?:${raw(words.otherDate)}|${oneOf(months)})${to}`,
      'u',
    ),
  }
}

export function grammarOf(locale: Locale) {
  const grammar = grammars.get(locale) ?? compile(locale)

  grammars.set(locale, grammar)

  return grammar
}
