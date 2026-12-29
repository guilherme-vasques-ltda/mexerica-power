import { readQuickDate } from '../personal-tasks/quickDate.ts'

import type { Locale } from '../../i18n/languages'

const clock = /^(\d{1,2})(?:h(\d{2})?|:(\d{2}))$/iu

/** Read an explicit day and time range. A bare time must not override a clicked day. */
export function eventSuggestion(text: string, now: Date, locale: Locale, zone: string) {
  if (locale !== 'pt-BR' && locale !== 'pt-PT') return null
  const words = text.trim().split(/\s+/u)
  const [from, start, to, end] = words.slice(-4)

  if (
    words.length < 6 ||
    from.toLowerCase() !== 'das' ||
    !/^[aà]s$/iu.test(to) ||
    !clock.test(start)
  )
    return null
  const finish = clock.exec(end)

  if (!finish) return null
  const prefix = words.slice(0, -4).join(' ')
  const when = readQuickDate(prefix + ' às ' + start, now, locale, zone)

  if (
    !when ||
    !('time' in when.due) ||
    !when.title ||
    !prefix.startsWith(when.title) ||
    when.title === prefix
  )
    return null
  const hour = Number(finish[1])
  const minute = Number(finish[2] ?? finish[3] ?? 0)

  if (hour > 23 || minute > 59) return null
  const endTime = String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0')

  if (endTime <= when.due.time) return null

  return {
    title: when.title,
    startDate: when.due.date,
    endDate: when.due.date,
    startTime: when.due.time,
    endTime,
  }
}
