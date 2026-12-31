// The line under each calendar in the filters: how current its events are, in the app's words.
import { locale, t } from '../../i18n/index.ts'
import { clockLabel } from '../clock-format/preference.ts'

import type { FreshSource } from './calendarFreshness.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' })

/** "2 min ago"; a clock ahead of this one reads as now, never as time to come. */
export function ago(readAt: string, now: Date): string {
  const past = Math.max(0, now.getTime() - Date.parse(readAt))

  if (past < MINUTE) return relative.format(0, 'second')
  if (past < HOUR) return relative.format(-Math.floor(past / MINUTE), 'minute')
  if (past < DAY) return relative.format(-Math.floor(past / HOUR), 'hour')

  return relative.format(-Math.floor(past / DAY), 'day')
}

export function freshnessText(
  { state, readAt }: Pick<FreshSource, 'state' | 'readAt'>,
  now: Date,
): { text: string; title?: string } {
  const title = readAt ? clockLabel(readAt, { dateStyle: 'medium', timeStyle: 'short' }) : undefined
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
