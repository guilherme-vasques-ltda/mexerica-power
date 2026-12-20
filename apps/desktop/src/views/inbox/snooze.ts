import { t } from '../../i18n/index.ts'
import { clockLabel } from '../../mexerica/clock-format/preference.ts'

import type { ClockFormat } from '../../mexerica/clock-format/preference.ts'

/**
 * When an Inbox question can be snoozed until, in local time: an hour from now,
 * tomorrow at 9:00 and next Monday at 9:00. On a Sunday those last two are one.
 */
export function snoozeTimes(now: Date, format?: ClockFormat): { label: string; until: Date }[] {
  const at9 = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 9)
  const monday = at9((8 - now.getDay()) % 7 || 7)
  const tomorrow = at9(1)

  return [
    { label: t('1 hour'), until: new Date(now.getTime() + 3_600_000) },
    {
      label: t('Tomorrow, {time}', { time: clockLabel(tomorrow, undefined, format) }),
      until: tomorrow,
    },
    ...(monday.getTime() === tomorrow.getTime()
      ? []
      : [
          {
            label: t('Next Monday, {time}', { time: clockLabel(monday, undefined, format) }),
            until: monday,
          },
        ]),
  ]
}

/** When a snoozed question comes back: its time today, else its weekday and time. */
export function returnTime(iso: string, now = new Date()): string {
  const at = new Date(iso)
  const today = at.toDateString() === now.toDateString()

  return clockLabel(at, today ? {} : { weekday: 'short' })
}
