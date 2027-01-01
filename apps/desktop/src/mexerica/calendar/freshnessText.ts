// The line under each calendar in the filters: how current its events are, in the app's words.
import { locale, t } from '../../i18n/index.ts'
import { clockLabel } from '../clock-format/preference.ts'

import type { FreshSource } from './calendarFreshness.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

// Where the system has no words for the language (Guarani), Spanish rather than English.
export const intlLocale = Intl.RelativeTimeFormat.supportedLocalesOf([locale]).length
  ? locale
  : 'es'
const relative = new Intl.RelativeTimeFormat(intlLocale, { numeric: 'auto', style: 'short' })

const startOfDay = (at: Date) => new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime()

/** "2 min ago"; a clock ahead of this one reads as now, never as time to come. */
export function ago(readAt: string, now: Date): string {
  const past = Math.max(0, now.getTime() - Date.parse(readAt))

  if (past < MINUTE) return relative.format(0, 'second')
  if (past < HOUR) return relative.format(-Math.floor(past / MINUTE), 'minute')
  if (past < DAY) return relative.format(-Math.floor(past / HOUR), 'hour')

  // Calendar days in the person's time zone: "yesterday" is the day before, not 24 to 48 hours.
  return relative.format(-Math.round((startOfDay(now) - startOfDay(new Date(readAt))) / DAY), 'day')
}

export function freshnessText(
  { state, readAt }: Pick<FreshSource, 'state' | 'readAt'>,
  now: Date,
): { text: string; title?: string } {
  const title = readAt
    ? clockLabel(readAt, { dateStyle: 'medium', timeStyle: 'short' }, undefined, intlLocale)
    : undefined
  const when = readAt && ago(readAt, now)
  const texts: Record<FreshSource['state'], () => string> = {
    complete: () => (when ? t('Updated {when}|calendar', { when }) : t('Updated|calendar')),
    partial: () => t('Incomplete|calendar'),
    stale: () => (when ? t('Not updated · last read {when}', { when }) : t('Not updated|calendar')),
    unread: () => t('Could not read|calendar'),
    reconnect: () => t('Connect again|calendar'),
    reading: () => t('Reading…'),
  }

  return { text: texts[state](), ...(title && state !== 'partial' ? { title } : {}) }
}
