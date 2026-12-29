import { locale } from '../../../i18n'

/** Compare both drafts in the published zone. Older servers only supply an offset. */
export function deadlineLabel(value: string, timeZone?: string) {
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(:\d{2}(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/u.exec(
    value,
  )

  if (!match) return value
  const date = new Date(timeZone ? value : match[1] + (match[2] ?? '') + 'Z')

  if (!Number.isFinite(date.getTime())) return value
  const seconds = match[2] && !/^:00(?:\.0+)?$/u.test(match[2])

  try {
    const label = new Intl.DateTimeFormat(locale, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      ...(seconds ? { second: '2-digit' } : {}),
      ...(date.getUTCMilliseconds() ? { fractionalSecondDigits: 3 } : {}),
      timeZone: timeZone ?? 'UTC',
    }).format(date)

    if (timeZone) return label + ' ' + timeZone

    return match[3] === 'Z' ? label + ' UTC' : label + ' UTC' + match[3]
  } catch {
    return value
  }
}
