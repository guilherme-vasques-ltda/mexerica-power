import assert from 'node:assert/strict'
import { test } from 'node:test'

import { civilToday, nextDate, nextRoutine, normalized, occurrence, validDate } from './dates.ts'

import type { Routine } from './contract.ts'

const date = (month: number, day: number, year: number | null = null) => ({
  id: 'd',
  label: 'Aniversário',
  month,
  day,
  year,
})
const routine = (patch: Partial<Routine>): Routine => ({
  id: 'r',
  label: 'Ligar',
  unit: 'month',
  every: 1,
  start: '2026-01-31',
  lastDone: null,
  paused: false,
  ...patch,
})

test('impossible days are refused and leap days need a leap year', () => {
  assert.equal(validDate(date(2, 30)), false)
  assert.equal(validDate(date(4, 31, 2026)), false)
  assert.equal(validDate(date(2, 29, 2027)), false)
  assert.equal(validDate(date(2, 29, 1900)), false)
  assert.equal(validDate(date(2, 29, 2000)), true)
  assert.equal(validDate(date(2, 29)), true)
  assert.equal(validDate(date(0, 1)), false)
})

test('a named date comes round today or next, with the age it marks', () => {
  assert.deepEqual(nextDate(date(12, 17, 1990), '2026-12-17'), { date: '2026-12-17', turns: 36 })
  assert.deepEqual(nextDate(date(12, 16, 1990), '2026-12-17'), { date: '2027-12-16', turns: 37 })
  assert.deepEqual(nextDate(date(2, 29, 2000), '2027-01-10'), { date: '2027-02-28', turns: 27 })
  assert.deepEqual(nextDate(date(2, 29), '2027-03-01'), { date: '2028-02-29', turns: null })
  assert.deepEqual(nextDate(date(2, 29, 2028), '2026-12-17'), { date: '2028-02-29', turns: null })
  assert.deepEqual(nextDate(date(12, 17, 2026), '2026-12-17'), { date: '2026-12-17', turns: null })
})

test('a routine counts from its start, so the end of short months does not drift', () => {
  assert.equal(occurrence('2026-01-31', 'month', 1, 1), '2026-02-28')
  assert.equal(occurrence('2026-01-31', 'month', 1, 2), '2026-03-31')
  assert.equal(occurrence('2024-02-29', 'year', 1, 1), '2025-02-28')
  assert.equal(occurrence('2024-02-29', 'year', 1, 4), '2028-02-29')
  assert.equal(occurrence('2026-12-28', 'week', 2, 1), '2027-01-11')
  assert.deepEqual(nextRoutine(routine({}), '2026-02-01'), { date: '2026-01-31', overdue: true })
  assert.deepEqual(nextRoutine(routine({ lastDone: '2026-02-28' }), '2026-03-01'), {
    date: '2026-03-31',
    overdue: false,
  })
  assert.deepEqual(
    nextRoutine(routine({ unit: 'day', every: 3, lastDone: '2026-02-10' }), '2026-02-10'),
    {
      date: '2026-02-12',
      overdue: false,
    },
  )
  assert.equal(nextRoutine(routine({ paused: true }), '2026-02-01'), null)
})

test('a routine without a real start day or a whole interval has no next time', () => {
  const lastDone = '2026-02-10'

  for (const unit of ['day', 'week', 'month', 'year'] as const)
    assert.equal(nextRoutine(routine({ unit, every: 0, lastDone }), '2026-02-10'), null)
  assert.equal(nextRoutine(routine({ every: 0 }), '2026-02-10'), null)
  assert.equal(nextRoutine(routine({ start: '' }), '2026-02-10'), null)
  assert.equal(nextRoutine(routine({ start: '', lastDone }), '2026-02-10'), null)
})

test('today is the civil day of the chosen time zone', () => {
  const instant = new Date('2026-12-17T01:30:00Z')

  assert.equal(civilToday(instant, 'America/Sao_Paulo'), '2026-12-16')
  assert.equal(civilToday(instant, 'Asia/Tokyo'), '2026-12-17')
  assert.equal(normalized('Ângela'), normalized('angela'))
})
