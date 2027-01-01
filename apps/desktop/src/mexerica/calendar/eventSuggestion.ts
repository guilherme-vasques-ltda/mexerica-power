import { readQuickDate } from '../personal-tasks/quickDate.ts'

import type { Locale } from '../../i18n/languages'

const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
]
const clock = (name: string, unit = '') =>
  String.raw`(?<${name}Hour>\d{1,2})(?:h(?<${name}Half>\d{2})?|:(?<${name}Minute>\d{2}))${unit}`
/** "das 14h às 15h", "das 14 às 15h30" or "de 14:00 até 15:00": the last hour says it is a time.
 * "das 7h às 9h da noite" says the half of the day for both hours. */
const RANGE = new RegExp(
  String.raw`(?<=^|\s)d(?:as|e|a) ${clock('from', '?')} (?:às|as|à|até(?: às| as| à)?) ${clock('to')}(?:\s(?:da|de|à|na|pela) (?:(?<early>manhã|madrugada)|(?<late>tarde|noite)))?(?=$|[\s,;.])`,
  'giu',
)
/** Words that may move a morning hour to the evening. */
const LATE = /(?<!\p{L})(?:tarde|noite|p\.?m)(?!\p{L})/iu
/** "15/01", "dia 15/01/2027" or "15 de janeiro". A lone "dia 15" does not say the month. */
const DATE = new RegExp(
  String.raw`(?<=^|\s)(?:(?:no |em )?dia |em )?(?<day>\d{1,2})(?:/(?<month>\d{1,2})(?:/(?<year>\d{4}))?| de (?<name>${MONTHS.join('|').replace('ç', '[çc]')})(?: de (?<of>\d{4}))?)(?=$|[\s,;.])`,
  'giu',
)
/** "toda sexta" and "a cada 15/01" repeat; one event would not. */
const REPEATS =
  /(?<!\p{L})(?:tod[ao]s?|cada|semanal(?:mente)?|quinzenal(?:mente)?|mensal(?:mente)?)(?!\p{L})/iu

/** "sexta a domingo" or "sexta até domingo" is more than one day. */
const NAMED_DAY = '(?:segunda|terça|quarta|quinta|sexta|sábado|domingo|hoje|amanhã)(?:-feira)?'
const SPAN_OF_DAYS = new RegExp(
  String.raw`(?<!\p{L})${NAMED_DAY} (?:a|à|ao|e|até(?: [ao])?) ${NAMED_DAY}(?!\p{L})`,
  'iu',
)

type Groups = Record<string, string | undefined>

const pad = (value: number) => String(value).padStart(2, '0')

function timeOf(groups: Groups, side: 'from' | 'to'): string | null {
  const written = Number(groups[`${side}Hour`])
  const hour = groups.late && written > 0 && written <= 12 ? written + 12 : written
  const minute = Number(groups[`${side}Half`] ?? groups[`${side}Minute`] ?? 0)

  return hour > 23 || minute > 59 ? null : `${pad(hour)}:${pad(minute)}`
}

/** The date written, this year or the next one when it has gone by; null when no calendar has it. */
function writtenDate(groups: Groups, today: string): string | null {
  const month = groups.name
    ? MONTHS.findIndex(
        (name) => name.replace('ç', 'c') === groups.name?.toLowerCase().replace('ç', 'c'),
      ) + 1
    : Number(groups.month)
  const stated = groups.year ?? groups.of
  const inYear = (year: number) => {
    const date = new Date(Date.UTC(year, month - 1, Number(groups.day)))

    return date.getUTCMonth() === month - 1 && date.getUTCDate() === Number(groups.day)
      ? date.toISOString().slice(0, 10)
      : null
  }

  if (stated) return inYear(Number(stated))
  const year = Number(today.slice(0, 4))
  const date = inYear(year)

  return date && date < today ? inYear(year + 1) : date
}

const EDGE = new Set(' ,;:–—-')

/** The words left, without the separators the day and the hours leave behind. */
function tidy(text: string): string {
  const line = text.split(/\s+/u).join(' ').replaceAll(' ,', ',')
  let first = 0
  let last = line.length

  while (first < last && EDGE.has(line.charAt(first))) first += 1
  while (last > first && EDGE.has(line.charAt(last - 1))) last -= 1

  return line.slice(first, last)
}

/**
 * Reads one day and one time range from the title of a new event, in Portuguese. When in doubt it
 * reads nothing. It only suggests: the person applies it.
 */
export function eventSuggestion(text: string, now: Date, locale: Locale, zone: string) {
  if ((locale !== 'pt-BR' && locale !== 'pt-PT') || REPEATS.test(text) || SPAN_OF_DAYS.test(text))
    return null
  const input = text.normalize('NFC')
  const ranges = [...input.matchAll(RANGE)]
  const range = ranges.at(0)

  if (!range || ranges.length > 1) return null
  const startTime = timeOf(range.groups ?? {}, 'from')
  const endTime = timeOf(range.groups ?? {}, 'to')

  if (!startTime || !endTime || endTime <= startTime) return null
  const before = input.slice(0, range.index)
  const after = input.slice(range.index + range[0].length)

  // "Festa da noite das 7h às 9h" does not say which seven.
  if (startTime < '12:00' && LATE.test(`${before} ${after}`)) return null
  const dates = [...`${before} ${after}`.matchAll(DATE)]
  const written = dates.at(0)

  if (dates.length > 1) return null
  const rest = tidy(`${before} ${after}`.replace(written?.[0] ?? '', ' '))
  const when = readQuickDate(
    written ? `${rest} às ${startTime}` : `${before} às ${startTime} ${after}`,
    now,
    locale,
    zone,
  )
  const title = tidy(when?.title ?? '')
  // When only the hour was taken out, the words name no day.
  const named = Boolean(when) && title !== rest

  if (written) {
    const startDate = writtenDate(
      written.groups ?? {},
      now.toLocaleDateString('en-CA', { timeZone: zone }),
    )

    // Two days in one title: nothing says which one is the event's.
    return startDate && rest && when && !named
      ? { title: rest, startDate, endDate: startDate, startTime, endTime }
      : null
  }
  if (!named || !title || !when || !('time' in when.due) || when.due.time !== startTime) return null

  return { title, startDate: when.due.date, endDate: when.due.date, startTime, endTime }
}
