import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { calendarSources } from './calendarSources.ts'

import type { Block, Item } from '../personal-tasks/contract.ts'

mock.module('../../api.ts', { namedExports: { api: {} } })
const {
  blockOccurrences,
  PERSONAL_SOURCE,
  parseReminders,
  reminderOccurrences,
  reminderSourceId,
  reminderSourceItems,
  taskOccurrences,
} = await import('./calendarPersonal.ts')
const {
  eventKindLabel,
  eventName,
  eventSessionId,
  eventTime,
  isAllDay,
  isRecord,
  occurrenceLabel,
} = await import('./calendarData.ts')

const reminder = (id: string, patch: Record<string, unknown> = {}) => ({
  id,
  sessionId: 'ana',
  teamId: 'alpha',
  text: `Call ${id}`,
  dueAt: '2026-12-18T15:00:00.000Z',
  timeZone: 'America/Sao_Paulo',
  kind: 'text',
  status: 'pending',
  attempts: 0,
  createdAt: '2026-12-17T10:00:00.000Z',
  ...patch,
})

const task = (id: string, patch: Partial<Item> = {}): Item => ({
  id,
  rev: 1,
  title: `Task ${id}`,
  listId: 'inbox',
  priority: 'none',
  due: { date: '2026-12-18' },
  completedAt: null,
  ...patch,
})

const day = new Date(2026, 11, 18)
const next = new Date(2026, 11, 19)

test('reminders: only the person’s own still to come, never a Bot’s alarm or an unknown row', () => {
  const rows = parseReminders({
    reminders: [
      reminder('dentist'),
      reminder('work', { kind: 'task' }),
      reminder('loop', { kind: 'alarm' }),
      reminder('done', { status: 'delivered' }),
      reminder('broken', { dueAt: 'soon' }),
      { id: 7 },
      null,
    ],
  })

  assert.deepEqual(
    rows?.map((row) => [row.id, row.kind]),
    [
      ['dentist', 'text'],
      ['work', 'task'],
    ],
  )
  assert.equal(parseReminders({ nope: [] }), null)
  assert.equal(parseReminders(null), null)
})

test('a reminder shows at its time, in its conversation’s colour and filter', () => {
  const rows = parseReminders({ reminders: [reminder('dentist')] }) ?? []
  const [row] = reminderOccurrences(
    rows,
    new Date('2026-12-18T00:00:00Z'),
    new Date('2026-12-19T00:00:00Z'),
  )

  assert.equal(row.key, 'reminder:dentist')
  assert.equal(row.start.toISOString(), '2026-12-18T15:00:00.000Z')
  assert.equal(eventName(row), 'Call dentist')
  assert.equal(eventSessionId(row), 'ana')
  assert.equal(isRecord(row), false)
  assert.match(occurrenceLabel(row, 'Ana'), /Call dentist · Ana · Reminder$/)

  const { sourceOf } = calendarSources(
    reminderSourceItems(rows),
    new Map([['ana', { sessionId: 'ana', title: 'Ana' }]]),
    () => true,
  )

  assert.equal(sourceOf({ id: reminderSourceId(rows[0]) }), 'bot:ana')
})

test('tasks: open ones with a due date, all-day on their day or at their time', () => {
  const rows = taskOccurrences(
    [
      task('day'),
      task('timed', {
        due: {
          date: '2026-12-18',
          time: '14:30',
          zone: 'UTC',
          offset: '+00:00',
          instant: '2026-12-18T14:30:00.000Z',
        },
      }),
      task('done', { completedAt: '2026-12-17T10:00:00Z' }),
      task('archived', { archivedAt: '2026-12-17T10:00:00Z' }),
      task('undated', { due: null }),
      task('tomorrow', { due: { date: '2026-12-19' } }),
    ],
    day,
    next,
  )

  assert.deepEqual(
    rows.map((row) => [row.key, row.allDay]),
    [
      ['task:day', true],
      ['task:timed', false],
    ],
  )
  assert.equal(rows[0].start.getTime(), day.getTime())
  assert.equal(rows[0].color, PERSONAL_SOURCE)
  assert.ok(isAllDay(rows[0]))
  assert.equal(eventTime(rows[0]), 'All day')
  assert.equal(eventSessionId(rows[0]), undefined)
  assert.match(occurrenceLabel(rows[0]), /All day · Task day · My tasks$/)
})

test('the person’s tasks have their own "Personal" source, listed after the Bots', () => {
  const { sources, sourceOf, colorOf } = calendarSources(
    [{ id: 'daily', targetSessionId: 'ana' }],
    new Map([['ana', { sessionId: 'ana', title: 'Ana' }]]),
    () => true,
    2,
  )

  assert.deepEqual(
    sources.map((source) => [source.key, source.kind, source.count]),
    [
      ['bot:ana', 'bot', 1],
      [PERSONAL_SOURCE, 'personal', 2],
    ],
  )
  assert.equal(sourceOf({ id: PERSONAL_SOURCE }), PERSONAL_SOURCE)
  assert.notEqual(colorOf({ id: PERSONAL_SOURCE }), colorOf({ id: 'daily' }))
})

test('time set aside shows at its hour with the task’s name, even without a deadline', () => {
  const block = (id: string, patch: Partial<Block> = {}): Block => ({
    id,
    rev: 1,
    taskId: 'report',
    date: '2026-12-18',
    time: '10:00',
    zone: 'America/Sao_Paulo',
    instant: new Date(2026, 11, 18, 10).toISOString(),
    minutes: 60,
    status: 'open',
    ...patch,
  })
  const rows = blockOccurrences(
    [
      block('plan'),
      block('done', { status: 'done' }),
      block('skipped', { status: 'skipped' }),
      block('orphan', { taskId: 'gone' }),
      block('tomorrow', { instant: next.toISOString() }),
    ],
    [task('report', { due: null })],
    day,
    next,
  )

  assert.deepEqual(
    rows.map((row) => [row.key, eventName(row), isAllDay(row), isRecord(row), eventKindLabel(row)]),
    [
      ['block:plan', 'Task report', false, false, 'Reserved time'],
      ['block:done', 'Task report', false, true, 'Done'],
    ],
  )
})
