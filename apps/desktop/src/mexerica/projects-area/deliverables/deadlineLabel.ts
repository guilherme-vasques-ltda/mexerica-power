import { locale } from '../../../i18n'

/** Preserve the stated wall clock and its offset even when the reviewer is elsewhere. */
export function deadlineLabel(value: string) {
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(:\d{2})?(Z|[+-]\d{2}:\d{2})$/u.exec(value)

  if (!match) return value
  const date = new Date(match[1] + (match[2] ?? '') + 'Z')

  if (!Number.isFinite(date.getTime())) return value
  const label = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: match[2] && match[2] !== ':00' ? 'medium' : 'short',
    timeZone: 'UTC',
  }).format(date)

  return match[3] === 'Z' ? label + ' UTC' : label + ' UTC' + match[3]
}
