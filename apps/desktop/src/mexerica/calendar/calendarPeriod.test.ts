import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  BLOCK_HEIGHT,
  calendarDays,
  HOUR_HEIGHT,
  shiftCalendarPeriod,
  timeGrid,
  visibleDays,
} from './calendarPeriod.ts'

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

test('the hour grid spans a working day around the occurrences and the current time', () => {
  const empty = timeGrid([[], []])

  assert.deepEqual([empty.hours[0].hour, empty.hours.at(-1)?.hour], [8, 16])
  assert.equal(empty.height, 9 * HOUR_HEIGHT)

  const late = timeGrid(
    [[{ key: 'late', start: new Date(2026, 11, 3, 23, 30) }]],
    new Date(2026, 11, 3, 6),
  )

  assert.deepEqual([late.hours[0].hour, late.hours.at(-1)?.hour], [5, 23])
  assert.equal(late.now, HOUR_HEIGHT)
  assert.equal(late.tops.get('late'), 18 * HOUR_HEIGHT + HOUR_HEIGHT / 2)
})

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute)

test('opens near actual work even if the local clock is at midnight', () => {
  const morning = timeGrid([[{ key: 'first', start: at(3, 9) }]], at(3, 0, 30))

  assert.equal(morning.initialTop, 7 * HOUR_HEIGHT)
  assert.equal(morning.hours[0].hour, 0)
  assert.equal(morning.now, HOUR_HEIGHT / 2)
  const early = timeGrid([[{ key: 'night', start: at(3, 1) }]], at(3, 11))

  assert.equal(early.initialTop, 0)
  assert.equal(timeGrid([[]], at(3, 0)).initialTop, 8 * HOUR_HEIGHT)
})

test('a crowded hour grows for every day instead of overlapping the next hour', () => {
  const grid = timeGrid([
    [
      { key: 'b', start: at(3, 16, 5) },
      { key: 'a', start: at(3, 16) },
      { key: 'c', start: at(3, 17) },
    ],
    [{ key: 'd', start: at(4, 16) }],
  ])
  const sixteen = grid.hours.find((row) => row.hour === 16)?.top ?? NaN
  const seventeen = grid.hours.find((row) => row.hour === 17)?.top ?? NaN

  assert.equal(grid.tops.get('a'), sixteen)
  assert.equal(grid.tops.get('b'), sixteen + BLOCK_HEIGHT + 2)
  assert.equal(grid.tops.get('d'), sixteen)
  assert.equal(seventeen - sixteen, 2 * BLOCK_HEIGHT + 4)
  assert.equal(grid.tops.get('c'), seventeen)
  assert.ok((grid.tops.get('b') ?? 0) + BLOCK_HEIGHT <= seventeen)
})
test('upcoming starts at local midnight and crosses calendar boundaries without skipping a day', () => {
  const oldZone = process.env.TZ

  try {
    process.env.TZ = 'America/New_York'
    const year = calendarDays('upcoming', new Date(2026, 11, 29, 19))

    assert.deepEqual(
      year.map((day) => day.getDate()),
      [29, 30, 31, 1, 2, 3, 4],
    )
    const dst = calendarDays('upcoming', new Date(2026, 2, 6, 21))

    assert.deepEqual(
      dst.map((day) => day.getDate()),
      [6, 7, 8, 9, 10, 11, 12],
    )
    assert.ok(dst.every((day) => day.getHours() === 0))
    assert.equal((dst[3].getTime() - dst[2].getTime()) / 3_600_000, 23)
  } finally {
    if (oldZone === undefined) delete process.env.TZ
    else process.env.TZ = oldZone
  }
})

test('the week shows as many days as fit, three to five or all seven, around the chosen day', () => {
  const week = calendarDays('week', new Date(2026, 11, 30))
  const shown = (width: number, day: number) =>
    visibleDays(width, week, week[day]).map((date) => week.findIndex((d) => +d === +date))

  assert.deepEqual(shown(664, 3), [0, 1, 2, 3, 4, 5, 6])
  assert.deepEqual(shown(663, 3), [1, 2, 3, 4, 5])
  assert.deepEqual(shown(560, 3), [1, 2, 3, 4, 5])
  assert.deepEqual(shown(559, 3), [2, 3, 4, 5])
  assert.deepEqual(shown(448, 3), [2, 3, 4, 5])
  assert.deepEqual(shown(447, 3), [2, 3, 4])
  assert.deepEqual(shown(336, 3), [2, 3, 4])
  assert.deepEqual(shown(335, 3), [3])
  assert.deepEqual(shown(0, 5), [5])
})

test('a partial week stays inside its ends and keeps the chosen day', () => {
  const week = calendarDays('week', new Date(2026, 11, 30))

  for (let width = 336; width < 664; width += 28) {
    for (const day of week) {
      const days = visibleDays(width, week, day)

      assert.ok(days.includes(day))
      assert.equal(week.indexOf(days.at(-1)!) - week.indexOf(days[0]), days.length - 1)
    }
    assert.equal(visibleDays(width, week, week[0])[0], week[0])
    assert.equal(visibleDays(width, week, week[6]).at(-1), week[6])
  }
  const otherTime = new Date(2026, 11, 30, 15, 45)

  assert.deepEqual(visibleDays(336, week, otherTime), week.slice(2, 5))
  assert.deepEqual(visibleDays(100, week.slice(0, 1), otherTime), week.slice(0, 1))
})
