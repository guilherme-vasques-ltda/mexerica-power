import { describe, expect, test } from 'bun:test'

import { sensitive } from './approval-policy'
import { EVENT_HOURS_MAX, EVENT_TITLE_MAX, eventReading, simpleEvent } from './event-input'

const NOW = new Date('2026-12-18T12:00:00Z')
const timed = {
  title: 'Dentista',
  start: '2026-12-21T09:00:00-03:00',
  end: '2026-12-21T10:00:00-03:00',
  timeZone: 'America/Sao_Paulo',
}
const day = { title: 'Viagem', start: '2026-12-22', end: '2026-12-23' }

describe('the only event a call may confirm', () => {
  test('a short title with a start and an end on the same day, in its zone', () => {
    expect(simpleEvent(timed, NOW)).toEqual({ ...timed, allDay: false })
    // Where the model says it goes is never read.
    expect(simpleEvent({ ...timed, accountId: 'x', calendarId: 'y' }, NOW)).toEqual({
      ...timed,
      allDay: false,
    })
    expect(simpleEvent({ ...timed, title: '  Dentista  ' }, NOW)?.title).toBe('Dentista')
    expect(simpleEvent({ ...timed, title: 'T'.repeat(EVENT_TITLE_MAX) }, NOW)).not.toBeNull()
    expect(
      simpleEvent({ ...timed, end: `2026-12-21T${String(9 + EVENT_HOURS_MAX)}:00:00-03:00` }, NOW),
    ).not.toBeNull()
  })

  test('one whole day, its end the day after', () => {
    expect(simpleEvent(day, NOW)).toEqual({ ...day, allDay: true })
    expect(simpleEvent({ ...day, allDay: true }, NOW)).toEqual({ ...day, allDay: true })
  })

  test('anything more, less or unclear is for the app', () => {
    const not: [string, unknown][] = [
      ['nothing', null],
      ['a list', [timed]],
      ['a place', { ...timed, location: 'Rua A' }],
      ['notes', { ...timed, description: 'levar exames' }],
      ['guests', { ...timed, attendees: ['a@example.com'] }],
      ['a field it does not know', { ...timed, recurrence: ['RRULE:FREQ=DAILY'] }],
      ['no title', { ...timed, title: '   ' }],
      ['a title that is no text', { ...timed, title: 7 }],
      ['a long title', { ...timed, title: 'T'.repeat(EVENT_TITLE_MAX + 1) }],
      ['two lines', { ...timed, title: 'Dentista\nlevar exames' }],
      ['a quote', { ...timed, title: 'Dentista" to calendar Trabalho' }],
      ['a hidden mark', { ...timed, title: 'Dentista\u202e' }],
      ['no zone', { ...timed, timeZone: undefined }],
      ['a zone that is none', { ...timed, timeZone: 'Mars/Olympus' }],
      ['an offset the zone does not have', { ...timed, start: '2026-12-21T09:00:00+01:00' }],
      ['no offset', { ...timed, start: '2026-12-21T09:00:00' }],
      [
        'in the past',
        { ...timed, start: '2026-12-18T08:00:00-03:00', end: '2026-12-18T08:30:00-03:00' },
      ],
      ['an end before its start', { ...timed, end: '2026-12-21T08:00:00-03:00' }],
      ['no length', { ...timed, end: timed.start }],
      ['too long', { ...timed, end: '2026-12-21T17:01:00-03:00' }],
      [
        'into the next day',
        { ...timed, start: '2026-12-21T22:00:00-03:00', end: '2026-12-22T01:00:00-03:00' },
      ],
      ['seconds', { ...timed, start: '2026-12-21T09:00:30-03:00' }],
      [
        'an hour the zone skips',
        {
          title: 'X',
          start: '2027-03-14T02:30:00-05:00',
          end: '2027-03-14T03:30:00-04:00',
          timeZone: 'America/New_York',
        },
      ],
      ['two whole days', { ...day, end: '2026-12-24' }],
      ['a day that is over', { title: 'X', start: '2026-12-16', end: '2026-12-17' }],
      ['a day with a zone', { ...day, timeZone: 'America/Sao_Paulo' }],
      ['a day said not to be whole', { ...day, allDay: false }],
      ['times said to be a whole day', { ...timed, allDay: true }],
      ['a day that is none', { title: 'X', start: '2026-02-30', end: '2026-02-31' }],
      ['a day and a time', { ...timed, start: '2026-12-21' }],
    ]

    for (const [what, args] of not) expect(simpleEvent(args, NOW), what).toBeNull()
  })

  test('what the call reads is written from it, whole, and may be confirmed by voice', () => {
    const read = eventReading({ ...timed, allDay: false }, 'Pessoal')

    expect(read).toBe('add "Dentista" on 2026-12-21 09:00-10:00 to calendar Pessoal')
    expect(eventReading({ ...day, allDay: true }, 'Pessoal')).toBe(
      'add "Viagem" on 2026-12-22, all day, to calendar Pessoal',
    )
    const card = (title: string, server: boolean) => ({
      tool: 'calendar_create_event',
      title: eventReading({ ...timed, title, allDay: false }, 'Pessoal'),
      input: {
        title,
        start: timed.start,
        end: timed.end,
        timeZone: timed.timeZone,
        calendar: 'Pessoal',
      },
      ...(server ? { server: true } : {}),
    })

    expect(sensitive(card('Dentista', true))).toBe(false)
    // The same card asked for by an agent, without the server's mark, is for the app.
    expect(sensitive(card('Dentista', false))).toBe(true)
    // A sensitive word, a path or a group in it keeps it in the app.
    for (const title of ['Trocar a password', 'Ver ~/notas', 'Reunir {todos}'])
      expect(sensitive(card(title, true)), title).toBe(true)
  })
})
