import { shiftDay } from './localDate.ts'
import { fold, grammarOf } from './quickDateGrammar.ts'

import type { Locale } from '../../i18n/languages'
import type { DayKind, Grammar } from './quickDateGrammar.ts'

/** The day, and maybe the hour, written in a quick task. `match` is the text it was read from. */
export type QuickDate = {
  title: string
  due: { date: string } | { date: string; time: string; zone: string }
  match: string
}

type Span = { start: number; end: number }
type Day = Span & { kind: DayKind; value: number; usable: boolean }
type Hour = Span & { minutes: number; needs: 'nothing' | 'context' | 'link' }

const EDGE = new Set(' ,;:–—-')

type Groups = Record<string, string | undefined>

/** The hour in 24 hours, from am/pm or from "in the afternoon"; `null` when they disagree. */
function hourOf(groups: Groups): number | null {
  const hour = Number(groups.h)
  const night = Boolean(groups.nightBefore ?? groups.nightAfter)
  const later = night || Boolean(groups.afternoonBefore ?? groups.afternoonAfter)

  if (groups.half) {
    if (hour < 1 || hour > 12) return null

    return (hour % 12) + (groups.half === 'p' ? 12 : 0)
  }
  if (night && (hour === 12 || hour < 6)) return null
  if ((groups.morningBefore ?? groups.morningAfter) && hour > 12) return null

  return later && hour < 12 ? hour + 12 : hour
}

function minutesOf(groups: Groups): number | null {
  const hour = hourOf(groups)
  const minute = Number(groups.m ?? groups.cjk ?? 0)

  return hour === null || hour > 23 || minute > 59 ? null : hour * 60 + minute
}

/** `3h` or `5点` may be a duration or a count, and `15.00` a price: they need more to be an hour. */
function needsOf(groups: Groups): Hour['needs'] {
  if (groups.sep === '.') return 'link'
  const named = Object.entries(groups).some(
    ([key, value]) => value !== undefined && /Before$|After$|^half$/u.test(key),
  )
  const vague = groups.soft !== undefined || (groups.h?.length === 1 && Number(groups.h) < 7)

  return vague && !named ? 'context' : 'nothing'
}

function readDays(text: string, grammar: Grammar): Day[] {
  return [...text.matchAll(grammar.day)].flatMap((found) => {
    const name = found.groups?.name ?? ''
    const named = grammar.names.get(name.replaceAll(/\s/gu, '-')) ?? grammar.names.get(name)
    const start = found.index

    return named
      ? [
          {
            ...named,
            start,
            end: start + found[0].length,
            usable: !grammar.notDay.test(text.slice(0, start)),
          },
        ]
      : []
  })
}

function readHours(text: string, grammar: Grammar): Hour[] | null {
  const hours: Hour[] = []

  for (const found of text.matchAll(grammar.hour)) {
    const groups: Groups = found.groups ?? {}
    const minutes = minutesOf(groups)

    if (minutes === null || grammar.notHour.test(text.slice(0, found.index))) return null
    hours.push({
      start: found.index,
      end: found.index + found[0].trimEnd().length,
      minutes,
      needs: needsOf(groups),
    })
  }

  return hours
}

/** The clock of `zone` at `now`: its civil day and the minutes since midnight. */
function clockIn(now: Date, zone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((entry) => entry.type === type)?.value ?? ''

  return {
    today: `${part('year')}-${part('month')}-${part('day')}`,
    minutes: Number(part('hour')) * 60 + Number(part('minute')),
  }
}

/** Takes the linking words before a span too, so "na sexta" leaves nothing behind. */
function widen(text: string, span: Span, words: RegExp): Span {
  const before = words.exec(text.slice(0, span.start))

  return before ? { start: before.index, end: span.end } : span
}

/** The text without the spans, and without the separators they leave at its ends. */
function without(text: string, spans: readonly Span[]) {
  let rest = ''
  let from = 0

  for (const { start, end } of spans) {
    rest += `${text.slice(from, start)} `
    from = end
  }
  rest = (rest + text.slice(from)).replaceAll(/\s+/gu, ' ')
  let first = 0
  let last = rest.length

  while (first < last && EDGE.has(rest.charAt(first))) first += 1
  while (last > first && EDGE.has(rest.charAt(last - 1))) last -= 1

  return rest.slice(first, last)
}

/** The one day and the one hour the text names, or `null` when it is not sure. */
function pick(text: string, grammar: Grammar): { day?: Day; hour?: Hour } | null {
  const mentions = readDays(text, grammar)
  const hours = readHours(text, grammar)

  if (!hours || hours.length > 1) return null
  const hour = hours.at(0)
  const beside = (day: Day) =>
    hour !== undefined &&
    grammar.gap.test(
      day.end <= hour.start ? text.slice(day.end, hour.start) : text.slice(hour.end, day.start),
    )
  const days = mentions.filter((day) => {
    if (beside(day)) return day.usable || (hour !== undefined && hour.end <= day.start)
    const last = !/[\p{L}\p{N}]/u.test(text.slice(day.end))

    return day.usable && (day.kind === 'near' || (day.kind === 'week' && last))
  })
  const day = days.at(0)
  const rivals = mentions.some(
    (other) =>
      other !== day && !other.usable && other.kind !== 'short' && other.value !== day?.value,
  )

  if (days.length > 1 || (day && rivals)) return null
  const sure =
    hour?.needs === 'nothing' ||
    (hour && grammar.at.test(text.slice(0, hour.start))) ||
    (hour?.needs === 'context' && day && beside(day))

  if (day) return { day, hour: sure ? hour : undefined }
  const elsewhere = mentions.some(({ kind }) => kind !== 'short') || grammar.otherDate.test(text)

  return sure && !elsewhere ? { hour } : null
}

/** How many days from today: the next such week day, and tomorrow for an hour already gone. */
function daysAhead(day: Day | undefined, hour: Hour | undefined, today: string, minutes: number) {
  if (!day) return hour && hour.minutes <= minutes ? 1 : 0
  if (day.kind === 'near') return day.value

  return (day.value - new Date(`${today}T00:00:00Z`).getUTCDay() + 7) % 7 || 7
}

const clockText = (minutes: number) =>
  [Math.floor(minutes / 60), minutes % 60].map((part) => String(part).padStart(2, '0')).join(':')

/**
 * Reads today, tomorrow, a week day and an hour from a quick task in the app's language.
 * When in doubt it reads nothing: a missing date is easier to notice than a wrong one.
 */
export function readQuickDate(
  input: string,
  now: Date,
  locale: Locale,
  zone: string,
): QuickDate | null {
  const original = input.normalize('NFC')
  const text = fold(original)
  const grammar = grammarOf(locale)
  const found = pick(text, grammar)

  if (!found) return null
  const { day, hour } = found
  const { today, minutes } = clockIn(now, zone)
  const date = shiftDay(today, daysAhead(day, hour, today, minutes))
  const spans = [
    ...(day ? [widen(text, day, grammar.on)] : []),
    ...(hour ? [widen(text, hour, grammar.at)] : []),
  ].sort((a, b) => a.start - b.start)
  const first = spans.at(0)
  const second = spans.at(1)

  if (first && second && grammar.gap.test(text.slice(first.end, Math.max(first.end, second.start))))
    spans.splice(0, 2, { start: first.start, end: second.end })

  return {
    title: without(original, spans) || original.trim(),
    due: hour ? { date, time: clockText(hour.minutes), zone } : { date },
    match: spans.map(({ start, end }) => original.slice(start, end)).join(' '),
  }
}
