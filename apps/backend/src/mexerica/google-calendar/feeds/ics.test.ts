import { describe, expect, test } from 'bun:test'

import { eventsInWindow, looksLikeCalendar } from './ics'

const cal = (...events: string[]) =>
  [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    ...events.flatMap((e) => ['BEGIN:VEVENT', e, 'END:VEVENT']),
    'END:VCALENDAR',
  ].join('\r\n')
const window = (from: string, to: string) => ({ from: Date.parse(from), to: Date.parse(to) })

describe('reading a calendar shared by link', () => {
  test('a single event in a named time zone, with folded lines and escapes', () => {
    const text = cal(
      'UID:a1\r\nDTSTART;TZID=America/Sao_Paulo:20261220T100000\r\nDTEND;TZID=America/Sao_Paulo:20261220T110000\r\nSUMMARY:Consulta\\, dentista\r\n  às 10h\r\nLOCATION:Rua Exemplo\\, 123',
    )
    const { events } = eventsInWindow(text, window('2026-12-19T00:00:00Z', '2026-12-21T00:00:00Z'))

    expect(events).toEqual([
      {
        uid: 'a1',
        title: 'Consulta, dentista às 10h',
        location: 'Rua Exemplo, 123',
        start: '2026-12-20T13:00:00.000Z',
        end: '2026-12-20T14:00:00.000Z',
        allDay: false,
        recurring: false,
      },
    ])
  })

  test('an all-day event keeps its civil dates, end exclusive', () => {
    const text = cal(
      'UID:b\r\nDTSTART;VALUE=DATE:20261225\r\nDTEND;VALUE=DATE:20261226\r\nSUMMARY:Natal',
    )
    const { events } = eventsInWindow(text, window('2026-12-24T00:00:00Z', '2026-12-31T00:00:00Z'))

    expect(events[0]).toMatchObject({ start: '2026-12-25', end: '2026-12-26', allDay: true })
  })

  test('a weekly rule on two days, with an excluded day and a moved occurrence', () => {
    const text = cal(
      'UID:w\r\nDTSTART:20261207T120000Z\r\nDTEND:20261207T130000Z\r\nRRULE:FREQ=WEEKLY;BYDAY=MO,WE\r\nEXDATE:20261216T120000Z\r\nSUMMARY:Aula',
      'UID:w\r\nRECURRENCE-ID:20261221T120000Z\r\nDTSTART:20261221T150000Z\r\nDTEND:20261221T160000Z\r\nSUMMARY:Aula (remarcada)',
    )
    const { events } = eventsInWindow(text, window('2026-12-14T00:00:00Z', '2026-12-24T00:00:00Z'))

    expect(events.map((e) => `${e.start} ${e.title}`)).toEqual([
      '2026-12-14T12:00:00.000Z Aula',
      '2026-12-21T15:00:00.000Z Aula (remarcada)',
      '2026-12-23T12:00:00.000Z Aula',
    ])
  })

  test('COUNT and UNTIL end a rule', () => {
    const counted = cal(
      'UID:c\r\nDTSTART:20261201T090000Z\r\nDURATION:PT30M\r\nRRULE:FREQ=DAILY;COUNT=3\r\nSUMMARY:X',
    )
    const until = cal(
      'UID:u\r\nDTSTART:20261201T090000Z\r\nDURATION:PT30M\r\nRRULE:FREQ=DAILY;UNTIL=20261202T090000Z\r\nSUMMARY:Y',
    )
    const range = window('2026-11-30T00:00:00Z', '2026-12-31T00:00:00Z')

    expect(eventsInWindow(counted, range).events).toHaveLength(3)
    expect(eventsInWindow(until, range).events).toHaveLength(2)
  })

  test('a monthly rule on the last Friday', () => {
    const text = cal(
      'UID:m\r\nDTSTART:20261030T180000Z\r\nDTEND:20261030T190000Z\r\nRRULE:FREQ=MONTHLY;BYDAY=-1FR\r\nSUMMARY:Fechamento',
    )
    const { events } = eventsInWindow(text, window('2026-11-01T00:00:00Z', '2027-01-01T00:00:00Z'))

    expect(events.map((e) => e.start.slice(0, 10))).toEqual(['2026-11-27', '2026-12-25'])
  })

  test('the wall-clock time holds across a daylight saving change', () => {
    const text = cal(
      'UID:d\r\nDTSTART;TZID=America/New_York:20261030T090000\r\nDTEND;TZID=America/New_York:20261030T100000\r\nRRULE:FREQ=DAILY;COUNT=5\r\nSUMMARY:Standup',
    )
    const { events } = eventsInWindow(text, window('2026-10-29T00:00:00Z', '2026-11-10T00:00:00Z'))

    expect(events.map((e) => e.start)).toEqual([
      '2026-10-30T13:00:00.000Z',
      '2026-10-31T13:00:00.000Z',
      '2026-11-01T14:00:00.000Z',
      '2026-11-02T14:00:00.000Z',
      '2026-11-03T14:00:00.000Z',
    ])
  })

  test('cancelled events, events outside the window and broken entries are left out', () => {
    const text = cal(
      'UID:x\r\nDTSTART:20261220T100000Z\r\nDTEND:20261220T110000Z\r\nSTATUS:CANCELLED\r\nSUMMARY:Cancelado',
      'UID:y\r\nDTSTART:20270120T100000Z\r\nDTEND:20270120T110000Z\r\nSUMMARY:Depois',
      'UID:z\r\nDTSTART:not-a-date\r\nSUMMARY:Quebrado',
    )

    expect(
      eventsInWindow(text, window('2026-12-01T00:00:00Z', '2027-01-01T00:00:00Z')).events,
    ).toEqual([])
  })

  test('a limit marks the read as truncated', () => {
    const text = cal(
      'UID:l\r\nDTSTART:20261201T090000Z\r\nDURATION:PT30M\r\nRRULE:FREQ=DAILY\r\nSUMMARY:Z',
    )
    const read = eventsInWindow(text, window('2026-12-01T00:00:00Z', '2026-12-31T00:00:00Z'), 5)

    expect(read.events).toHaveLength(5)
    expect(read.truncated).toBe(true)
  })

  test('only an iCalendar file counts as a calendar', () => {
    expect(looksLikeCalendar('BEGIN:VCALENDAR\r\nEND:VCALENDAR')).toBe(true)
    expect(looksLikeCalendar('<html>login</html>')).toBe(false)
  })
})
