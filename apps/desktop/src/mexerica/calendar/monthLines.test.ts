import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { dayKey } from '../../views/triggers/calendar/model.ts'

import type { AgentTrigger } from '../../api/agent-trigger-types.ts'
import type { CalendarOccurrence } from './calendarData.ts'
import type { GoogleOccurrence } from './calendarGoogle.ts'
import type { LoopOccurrence } from './calendarLoops.ts'

mock.module('../../api.ts', { namedExports: { api: {} } })
const { monthLines } = await import('./monthLines.ts')
const { byStart, calendarOccurrences } = await import('./calendarData.ts')

const at = (hour: number) => new Date(Date.UTC(2026, 11, 28, hour))
const now = at(9)
const trigger: AgentTrigger = {
  id: 'stock',
  name: 'Stock',
  userId: 'viewer',
  teamId: 'shop',
  targetSessionId: 'bot-a',
  triggerType: 'cron',
  cronExpression: '0 11-18 * * *',
  timeZone: 'UTC',
  enabled: true,
  messageTemplate: '',
  createdAt: at(0).toISOString(),
  updatedAt: at(0).toISOString(),
}
const row = (
  hour: number,
  status: CalendarOccurrence['status'] = 'scheduled',
  routine = trigger,
): CalendarOccurrence => ({
  key: `${routine.id}:${hour}:${status}`,
  trigger: routine,
  start: at(hour),
  status,
  color: routine.targetSessionId ?? '',
})

test('keeps zero to three schedules individual and groups four after filtering', () => {
  const schedules = Object.freeze([row(10), row(11), row(12), row(13)])

  for (const size of [0, 1, 3]) {
    const filtered = schedules.slice(0, size)

    assert.deepEqual(
      monthLines(filtered, now),
      filtered.map((entry) => ({ key: entry.key, row: entry, count: 1 })),
    )
  }
  const [group] = monthLines(schedules, now)

  assert.equal(monthLines(schedules, now).length, 1)
  assert.equal(group.row, schedules[0])
  assert.equal(group.count, 4)
  assert.notEqual(group.key, group.row.key)
  assert.equal(group.key, monthLines(schedules, now)[0].key)
})

test('eight times take one line alongside a failure at ten and interview at fifteen', () => {
  const schedule = calendarOccurrences([trigger], at(0), at(24), now)
  const failure = row(10, 'missed')
  const interview = {
    key: 'interview',
    start: at(15),
    status: 'scheduled',
    google: { title: 'Interview' },
  } as GoogleOccurrence
  const events = [...schedule, failure, interview].sort(byStart)
  const lines = monthLines(events, now)

  assert.equal(events.length, 10)
  assert.deepEqual(
    lines.map((line) => line.row),
    [failure, schedule[0], interview],
  )
  assert.deepEqual(
    lines.map((line) => line.count),
    [1, 8, 1],
  )
})

test('does not group past or current times, pauses, records, Loops or homonymous automations together', () => {
  const other = { ...trigger, id: 'other', targetSessionId: 'bot-b' }
  const records = [row(7, 'started'), row(8), row(9), row(13, 'paused'), row(14, 'missed')]
  const loops = [11, 12, 13, 14]
    .map((hour) => ({
      ...row(hour),
      trigger: undefined,
      loop: { id: trigger.id, reason: 'Check' },
    }))
    .map(({ trigger: _trigger, ...loop }) => loop as LoopOccurrence)
  const times = [10, 11, 12, 13].flatMap((hour) => [row(hour), row(hour, 'scheduled', other)])
  const lines = monthLines([...records, ...loops, ...times].sort(byStart), now)

  assert.deepEqual(
    lines.filter(({ count }) => count > 1).map(({ row: first, count }) => [first, count]),
    [
      [times[0], 4],
      [times[1], 4],
    ],
  )
  assert.ok(
    [...records, ...loops].every((entry) =>
      lines.some((line) => line.row === entry && line.count === 1),
    ),
  )
})

test('groups inside the viewer day across a UTC month boundary and a DST overlap', (context) => {
  const zone = process.env.TZ

  process.env.TZ = 'America/New_York'
  context.after(() => {
    if (zone === undefined) delete process.env.TZ
    else process.env.TZ = zone
  })
  const dayA = new Date(2026, 9, 31)
  const dayB = new Date(2026, 10, 1)
  const dayC = new Date(2026, 10, 2)
  const rows = calendarOccurrences([{ ...trigger, cronExpression: '30 * * * *' }], dayA, dayC, dayA)
  const fromDay = (day: Date) => rows.filter((item) => dayKey(item.start) === dayKey(day))
  const [october] = monthLines(fromDay(dayA), dayA)
  const [november] = monthLines(fromDay(dayB), dayA)

  assert.equal(october.count, 24)
  assert.equal(november.count, 25)
  assert.equal(october.row.start.toISOString(), '2026-10-31T04:30:00.000Z')
  assert.equal(november.row.start.toISOString(), '2026-11-01T04:30:00.000Z')
  assert.equal(fromDay(dayB).filter((item) => item.start.getHours() === 1).length, 2)
})
