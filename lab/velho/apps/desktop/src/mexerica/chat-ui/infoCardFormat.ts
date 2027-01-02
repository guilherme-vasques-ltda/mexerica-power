import { locale } from '../../i18n/index.ts'

import type { InfoCardStat } from '@mexerica/chat-ui'

export type InfoCardDelta = NonNullable<InfoCardStat['delta']>

/** A number in the app's language; text the Bot wrote stays as it wrote it. */
export function formatStatValue(value: number | string, language: string = locale): string {
  return typeof value === 'number' ? new Intl.NumberFormat(language).format(value) : value
}

/** A date in the app's language; a date-only value is read as that calendar day, not UTC. */
export function formatAsOf(asOf: string, language: string = locale): string {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/u.test(asOf)
  const date = new Date(dateOnly ? `${asOf}T00:00:00` : asOf)

  if (Number.isNaN(date.getTime())) return asOf

  return new Intl.DateTimeFormat(language, {
    dateStyle: 'medium',
    ...(dateOnly ? {} : { timeStyle: 'short' }),
  }).format(date)
}

/** Good, bad or neutral: a fall can be good (`good: 'down'`), and no `good` is neutral. */
export function deltaTone(delta: InfoCardDelta): 'good' | 'bad' | 'neutral' {
  if (!delta.good || delta.direction === 'flat') return 'neutral'

  return delta.direction === delta.good ? 'good' : 'bad'
}
