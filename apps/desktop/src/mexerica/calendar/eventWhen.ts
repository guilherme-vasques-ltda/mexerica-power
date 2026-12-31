// The day and hours of a Google event, as its card and the change notice write them.
import { locale, t } from '../../i18n/index.ts'

import { dayFormat } from './calendarData.ts'
import { googleSpan } from './calendarGoogle.ts'

import type { GoogleCalendarEvent } from '../../../shared/mexerica/google-calendar.ts'

const timeFormat = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' })

export function eventWhen(event: Pick<GoogleCalendarEvent, 'start' | 'end' | 'allDay'>) {
  const { start, end } = googleSpan(event)
  const hours = event.allDay
    ? t('All day')
    : // Isolated, so the two times keep their order in a right-to-left language.
      `\u2068${timeFormat.format(start)} – ${timeFormat.format(end)}\u2069`

  return `${dayFormat.format(start)} · ${hours}`
}
