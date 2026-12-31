// The day and hours of a Google event, as its card and the change notice write them.
import { locale, t } from '../../i18n/index.ts'

import { dayFormat } from './calendarData.ts'
import { googleSpan } from './calendarGoogle.ts'

import type { GoogleCalendarEvent } from '../../../shared/mexerica/google-calendar.ts'

const timeFormat = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' })

export function eventWhen(event: Pick<GoogleCalendarEvent, 'start' | 'end' | 'allDay'>) {
  const { start, end } = googleSpan(event)

  if (event.allDay) {
    // The end of an all-day event is the day after its last one.
    const last = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1)
    const days = last > start ? dayFormat.formatRange(start, last) : dayFormat.format(start)

    return `${days} · ${t('All day')}`
  }
  // Isolated, so the times keep their order in a right-to-left language.
  const isolated = (text: string) => `\u2068${text}\u2069`

  const moment = (date: Date, hours: string) => `${dayFormat.format(date)} · ${isolated(hours)}`

  if (start.toDateString() === end.toDateString())
    return moment(start, `${timeFormat.format(start)} – ${timeFormat.format(end)}`)
  const at = (date: Date) => moment(date, timeFormat.format(date))

  return `${at(start)} – ${at(end)}`
}
