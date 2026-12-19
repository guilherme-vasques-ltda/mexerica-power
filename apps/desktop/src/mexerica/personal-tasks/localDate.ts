/** Dates and times typed and shown in the app's language, whatever the system's is. */

type Part = 'day' | 'month' | 'year'

const formatters = new Map<string, Intl.DateTimeFormat>()

function numeric(locale: string) {
  let formatter = formatters.get(locale)

  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      timeZone: 'UTC',
      calendar: 'gregory',
      numberingSystem: 'latn',
    })
    formatters.set(locale, formatter)
  }

  return formatter
}

const civil = (iso: string) => new Date(`${iso}T00:00:00Z`)

/** A civil `yyyy-mm-dd` as the locale writes it in digits: day, month, year in pt-BR. */
export function dateText(iso: string, locale: string): string {
  return iso ? numeric(locale).format(civil(iso)) : ''
}

/**
 * Reads a typed date in the locale's own order. `complete` is for text still being typed:
 * it wants the three parts and a four-digit year, so `17/12/20` is not taken for 2020.
 */
export function parseDate(
  text: string,
  locale: string,
  thisYear: number,
  complete = false,
): string | null {
  const digits = text.match(/\d+/gu) ?? []
  const order = numeric(locale)
    .formatToParts(civil('2001-02-03'))
    .map(({ type }) => type)
    .filter((type): type is Part => type === 'day' || type === 'month' || type === 'year')
  const parts = digits.length === 2 && !complete ? order.filter((part) => part !== 'year') : order

  if (digits.length !== parts.length || /[^\d\s./\-年月日]/u.test(text)) return null
  const read: Record<Part, number> = { day: 0, month: 0, year: thisYear }

  parts.forEach((part, index) => {
    read[part] = Number(digits[index])
  })
  const yearText = digits[parts.indexOf('year')]

  if (yearText && yearText.length < 4) {
    if (complete || yearText.length !== 2) return null
    read.year += 2000
  }
  if (read.year < 1000 || read.year > 9999) return null
  const iso = [
    String(read.year).padStart(4, '0'),
    String(read.month).padStart(2, '0'),
    String(read.day).padStart(2, '0'),
  ].join('-')
  const date = civil(iso)

  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null
}

export function shiftDay(iso: string, days: number): string {
  const date = civil(iso)

  date.setUTCDate(date.getUTCDate() + days)

  return date.toISOString().slice(0, 10)
}

/** Reads `16:30`, `16h30`, `1630`, `16` or `4:30 pm` as `16:30`. */
export function parseTime(text: string): string | null {
  let body = text.toLowerCase().replaceAll(/[\s.]/gu, '')
  const half = body.endsWith('am') ? 'a' : body.endsWith('pm') ? 'p' : ''

  if (half) body = body.slice(0, -2)
  if (body.endsWith('h')) body = body.slice(0, -1)
  const parts = /^\d{3,4}$/u.test(body) ? [body.slice(0, -2), body.slice(-2)] : body.split(/[:h]/u)

  if (
    parts.length > 2 ||
    !parts.every((part, index) => /^\d{1,2}$/u.test(part) && (index === 0 || part.length === 2))
  )
    return null
  let hour = Number(parts[0])
  const minute = Number(parts[1] ?? 0)

  if (half) {
    if (hour < 1 || hour > 12) return null
    hour = (hour % 12) + (half === 'p' ? 12 : 0)
  }
  if (hour > 23 || minute > 59) return null

  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}
