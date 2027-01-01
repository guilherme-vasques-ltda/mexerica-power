// The sign of a change in the all-day row and in the month.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import type { GoogleCalendarEvent } from '../../../shared/mexerica/google-calendar'

Object.defineProperty(globalThis, 'window', { configurable: true, value: {} })
mock.module('../../i18n', () => ({ locale: 'en', t: (key: string) => key.split('|')[0] }))

const { dayKey } = await import('../../views/triggers/calendar/model')
const { AllDayRow } = await import('./AllDayRow')
const { CalendarMonth } = await import('./CalendarMonth')
const { googleOccurrences } = await import('./calendarGoogle')

const day = new Date(2030, 4, 2)
const event: GoogleCalendarEvent = {
  id: 'e',
  source: 'google',
  accountId: 'a',
  calendarId: 'c',
  calendarName: 'Team',
  title: 'Offsite',
  start: '2030-05-02',
  end: '2030-05-03',
  allDay: true,
  location: null,
  attendees: [],
  recurring: false,
  canEdit: true,
  htmlLink: null,
}
const save = { phase: 'refused' as const, side: 'google' as const, asked: event, google: event }
const rows = googleOccurrences([{ ...event, save }], day, new Date(2030, 4, 3))

test('an all-day event and a month line carry the sign and say it to a screen reader', () => {
  const allDay = renderToStaticMarkup(
    createElement(AllDayRow, {
      days: [day],
      rows: [rows],
      template: {},
      openOccurrence: () => {},
    }),
  )
  const month = renderToStaticMarkup(
    createElement(CalendarMonth, {
      days: [day],
      day,
      now: day,
      events: new Map([[dayKey(day), rows]]),
      botName: () => undefined,
      openDay: () => {},
      openOccurrence: () => {},
    }),
  )

  for (const markup of [allDay, month]) {
    assert.match(markup, /<svg[^>]*aria-label="Not saved"/u)
    assert.match(markup, /<button[^>]*aria-label="[^"]*Offsite[^"]*Not saved"/u)
  }
})
