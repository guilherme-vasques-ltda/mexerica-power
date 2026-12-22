import { describe, expect, test } from 'bun:test'

import { dateWarnings } from './date-checks'

// Wednesday, 23 December 2026, 10:00 in São Paulo.
const now = new Date('2026-12-23T13:00:00Z')
const check = (start: string, asked?: string, more: { end?: string; allDay?: boolean } = {}) =>
  dateWarnings({ start, asked, now, ...more })

describe('date checks', () => {
  test('a coherent proposal has no warning', () => {
    expect(check('2026-12-24T15:00:00-03:00', 'marca amanhã às 15h')).toEqual([])
    expect(
      check('2026-12-24T15:00:00-03:00', undefined, { end: '2026-12-24T16:00:00-03:00' }),
    ).toEqual([])
  })

  test('a start already past, past a minute of tolerance', () => {
    expect(check('2026-12-23T09:00:00-03:00')).toEqual(['in_past'])
    expect(check('2026-12-23T09:59:30-03:00')).toEqual([])
    expect(check('2025-12-24T15:00:00-03:00')).toEqual(['in_past'])
  })

  test('an all-day date is past only when its day is over', () => {
    expect(check('2026-12-23T00:00:00-03:00', undefined, { allDay: true })).toEqual([])
    expect(check('2026-12-22T00:00:00-03:00', undefined, { allDay: true })).toEqual(['in_past'])
  })

  test('an end at or before the start', () => {
    expect(
      check('2026-12-24T15:00:00-03:00', undefined, { end: '2026-12-24T15:00:00-03:00' }),
    ).toEqual(['end_before_start'])
    expect(
      dateWarnings({ end: '2026-12-24T15:00:00-03:00', now }),
      'an end on its own says nothing',
    ).toEqual([])
  })

  test.each([
    ['hoje', '2026-12-23T18:00:00-03:00', '2026-12-24T18:00:00-03:00'],
    ['today', '2026-12-23T18:00:00-03:00', '2026-12-24T18:00:00-03:00'],
    ['amanhã', '2026-12-24T09:00:00-03:00', '2026-12-25T09:00:00-03:00'],
    ['tomorrow', '2026-12-24T09:00:00-03:00', '2026-12-25T09:00:00-03:00'],
    ['nesta semana', '2026-12-27T09:00:00-03:00', '2026-12-28T09:00:00-03:00'],
    ['this week', '2026-12-27T09:00:00-03:00', '2026-12-28T09:00:00-03:00'],
    ['semana que vem', '2026-12-28T09:00:00-03:00', '2027-01-04T09:00:00-03:00'],
    ['next week', '2027-01-03T09:00:00-03:00', '2026-12-27T09:00:00-03:00'],
    ['este mês', '2026-12-31T09:00:00-03:00', '2027-01-01T09:00:00-03:00'],
    ['this month', '2026-12-31T09:00:00-03:00', '2027-01-01T09:00:00-03:00'],
  ])('%s: inside the window and outside it', (asked, inside, outside) => {
    expect(check(inside, `muda para ${asked}`)).toEqual([])
    expect(check(outside, `muda para ${asked}`)).toEqual(['outside_requested_window'])
  })

  test('two windows, or "depois de amanhã", are not guessed', () => {
    expect(check('2027-01-05T09:00:00-03:00', 'move de hoje para amanhã')).toEqual([])
    expect(check('2026-12-25T09:00:00-03:00', 'deixa para depois de amanhã')).toEqual([])
    expect(check('2026-12-25T09:00:00-03:00', 'the day after tomorrow')).toEqual([])
  })

  test('the day is the one of the offset written, across zones and summer time', () => {
    // 23:30 on the 24th in São Paulo is already the 25th in UTC.
    expect(check('2026-12-24T23:30:00-03:00', 'amanhã')).toEqual([])
    expect(check('2026-12-25T02:30:00Z', 'tomorrow')).toEqual(['outside_requested_window'])
    expect(check('2026-12-24T23:30:00+00:00', 'tomorrow')).toEqual([])
    // London moves to summer time on 28 March 2027.
    const spring = new Date('2027-03-27T23:30:00Z')

    expect(
      dateWarnings({ start: '2027-03-28T09:00:00+01:00', asked: 'today', now: spring }),
    ).toEqual([])
  })

  test('more than a year ahead with no year written', () => {
    expect(check('2028-01-05T09:00:00-03:00', 'marca dia 5 de janeiro')).toEqual(['far_future'])
    expect(check('2028-01-05T09:00:00-03:00', 'marca em janeiro de 2028')).toEqual([])
  })

  test('a date without offset or a value that is no date says nothing', () => {
    expect(check('2026-12-01')).toEqual([])
    expect(check('2026-12-01T09:00:00')).toEqual([])
    expect(dateWarnings({ start: 5, now })).toEqual([])
  })
})
