import assert from 'node:assert/strict'
import { test } from 'node:test'

import { calendarDays, shiftCalendarPeriod } from './calendarPeriod.ts'

test('day, week and month show the appropriate dates around the same anchor', () => {
  const anchor = new Date(2026, 11, 3, 14)
  const day = calendarDays('day', anchor)
  const week = calendarDays('week', anchor)
  const month = calendarDays('month', anchor)

  assert.deepEqual(day, [new Date(2026, 11, 3)])
  assert.equal(week.length, 7)
  assert.deepEqual([week[0], week.at(-1)], [new Date(2026, 10, 29), new Date(2026, 11, 5)])
  assert.equal(month.length, 35)
  assert.deepEqual([month[0], month.at(-1)], [new Date(2026, 10, 29), new Date(2027, 0, 2)])
})

test('moves by the active period, clamping a long month at the end of February', () => {
  const anchor = new Date(2028, 0, 31)

  assert.deepEqual(shiftCalendarPeriod('day', anchor, -1), new Date(2028, 0, 30))
  assert.deepEqual(shiftCalendarPeriod('week', anchor, 1), new Date(2028, 1, 7))
  assert.deepEqual(shiftCalendarPeriod('month', anchor, 1), new Date(2028, 1, 29))
  assert.deepEqual(shiftCalendarPeriod('month', anchor, -1), new Date(2027, 11, 31))
})
