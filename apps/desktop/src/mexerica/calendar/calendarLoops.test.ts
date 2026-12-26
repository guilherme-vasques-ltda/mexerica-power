import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { calendarSources } from './calendarSources.ts'

import type { LoopRow } from '../loops/contract.ts'

mock.module('../../api.ts', { namedExports: { api: {} } })
const { loopOccurrences, loopSourceId, loopSourceItems } = await import('./calendarLoops.ts')
const { byStart, eventName, eventSessionId, isLoopEvent, isRecord, occurrenceLabel } =
  await import('./calendarData.ts')
const { groupUpcoming } = await import('./upcoming.ts')

const loop = (id: string, patch: Partial<LoopRow> = {}): LoopRow => ({
  id,
  sessionId: 'ana',
  reason: `Wait for ${id}`,
  check: 'Is the PR merged?',
  status: 'active',
  checks: 1,
  maxChecks: 10,
  nextCheckAt: '2026-12-18T12:00:00Z',
  deadlineAt: '2026-12-30T00:00:00Z',
  createdAt: '2026-12-17T10:00:00Z',
  endedAt: null,
  outcome: null,
  tokensWeek: 0,
  tokensTotal: 0,
  forgotten: false,
  ...patch,
})

const day = new Date('2026-12-18T00:00:00Z')
const next = new Date('2026-12-19T00:00:00Z')

test('places only the next check of each running loop, inside the period', () => {
  const rows = loopOccurrences(
    [
      loop('merge'),
      loop('paused', { status: 'paused' }),
      loop('settled', { status: 'resolved', nextCheckAt: null, endedAt: '2026-12-17T11:00:00Z' }),
      loop('later', { nextCheckAt: '2026-12-19T00:00:00Z' }),
      loop('none', { nextCheckAt: null }),
    ],
    day,
    next,
  )

  assert.deepEqual(
    rows.map((row) => row.key),
    ['loop:merge'],
  )
  assert.equal(rows[0].start.toISOString(), '2026-12-18T12:00:00.000Z')
  assert.equal(rows[0].status, 'scheduled')
  assert.equal(rows[0].color, 'loop:merge')
})

test('a loop check reads as one: its reason, its conversation and the check it will be', () => {
  const [row] = loopOccurrences([loop('merge', { checks: 2, maxChecks: 10 })], day, next)

  assert.ok(isLoopEvent(row))
  assert.match(occurrenceLabel(row), /Auto Generated/)
  assert.equal(eventName(row), 'Wait for merge')
  assert.equal(eventSessionId(row), 'ana')
  assert.equal(isRecord(row), false)
  assert.match(occurrenceLabel(row, 'Ana'), /Wait for merge · Ana · Loop check 3 of 10/)
})

test('upcoming keeps just the next future check of an active loop', () => {
  const rows = loopOccurrences(
    [
      loop('merge'),
      loop('passed', { nextCheckAt: '2026-12-18T08:00:00Z' }),
      loop('paused', { status: 'paused' }),
    ],
    day,
    next,
  )
  const groups = groupUpcoming(rows, new Date('2026-12-18T10:00:00Z'))

  assert.deepEqual(
    groups.map(({ row, count }) => [row.key, count]),
    [['loop:merge', 1]],
  )
})

test('loop checks sort with the other events by time, then by name', () => {
  const rows = loopOccurrences(
    [
      loop('b', { nextCheckAt: '2026-12-18T09:00:00Z' }),
      loop('a', { nextCheckAt: '2026-12-18T09:00:00Z' }),
      loop('c', { nextCheckAt: '2026-12-18T08:00:00Z' }),
    ],
    day,
    next,
  ).sort(byStart)

  assert.deepEqual(
    rows.map((row) => row.loop.id),
    ['c', 'a', 'b'],
  )
})

test('a loop files under the Bot it runs in, sharing that Bot’s filter and colour', () => {
  const conversations = new Map([
    ['ana', { sessionId: 'ana', title: 'Ana' }],
    ['task', { sessionId: 'task', title: 'Task', parentSessionId: 'ana' }],
  ])
  const loops = [loop('own'), loop('task', { sessionId: 'task' })]
  const { sources, sourceOf, colorOf } = calendarSources(
    [{ id: 'daily', targetSessionId: 'ana' }, ...loopSourceItems(loops)],
    conversations,
    (row) => row.sessionId === 'ana',
  )

  assert.deepEqual(
    sources.map((source) => [source.key, source.count]),
    [['bot:ana', 3]],
  )
  for (const item of loops) {
    assert.equal(sourceOf({ id: loopSourceId(item) }), 'bot:ana')
    assert.equal(colorOf({ id: loopSourceId(item) }), colorOf({ id: 'daily' }))
  }
})
