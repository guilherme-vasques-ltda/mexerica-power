import assert from 'node:assert/strict'
import { test } from 'node:test'

import { filterCounts, groupTasks, todayProgress } from './groups.ts'

import type { Item } from './contract.ts'

const today = '2027-01-10'
const item = (id: string, fields: Partial<Item> = {}): Item => ({
  id,
  rev: 1,
  title: id,
  completedAt: null,
  priority: 'none',
  listId: 'inbox',
  due: null,
  ...fields,
})
const items = [
  item('unscheduled'),
  item('late', { due: { date: '2027-01-09' } }),
  item('soon', { due: { date: '2027-01-11' } }),
  item('civil', { due: { date: today } }),
  item('important', { due: { date: today }, priority: 'high' }),
  item('timed', {
    due: {
      date: today,
      time: '13:00',
      zone: 'America/Sao_Paulo',
      offset: '-03:00',
      instant: '2027-01-10T16:00:00Z',
    },
  }),
  item('completed', { completedAt: '2027-01-10T16:00:00Z' }),
]

test('Today separates timed, flexible and overdue items without treating undated items as overdue', () => {
  const groups = groupTasks(items, 'today', today, 'America/Sao_Paulo')

  assert.deepEqual(
    groups.map(({ key, items }) => [key, items.map(({ id }) => id)]),
    [
      ['overdue', ['late']],
      ['timed', ['timed']],
      ['flexible', ['important', 'civil']],
    ],
  )
})

test('a date-only task keeps its civil date; a fixed time follows the viewing zone', () => {
  const groups = groupTasks(items, 'today', today, 'Pacific/Auckland')

  assert.deepEqual(
    groups.flatMap((group) => group.items.map(({ id }) => id)),
    ['late', 'important', 'civil'],
  )
  assert.deepEqual(
    groupTasks(items, 'completed', today, 'UTC')[0]?.items.map(({ id }) => id),
    ['completed'],
  )
  assert.deepEqual(
    groupTasks(items, 'undated', today, 'UTC')[0]?.items.map(({ id }) => id),
    ['unscheduled'],
  )
})

test('All keeps future dates in a later group and hides archived items everywhere but Archived', () => {
  const extra = [
    ...items,
    item('next-month', { due: { date: '2027-02-10' } }),
    item('archived', { archivedAt: '2027-01-09T10:00:00Z' }),
  ]
  const groups = groupTasks(extra, 'all', today, 'America/Sao_Paulo')

  assert.deepEqual(
    groups.map(({ key, items }) => [key, items.map(({ id }) => id)]),
    [
      ['overdue', ['late']],
      ['timed', ['timed']],
      ['flexible', ['unscheduled', 'important', 'civil']],
      ['later', ['soon', 'next-month']],
    ],
  )
  assert.deepEqual(
    groupTasks(extra, 'archived', today, 'UTC').map(({ items }) => items.map(({ id }) => id)),
    [['archived']],
  )
  assert.deepEqual(
    groupTasks(extra, 'upcoming', today, 'UTC').flatMap(({ items }) => items.map(({ id }) => id)),
    ['soon'],
  )
})

test('progress counts today and the occurrences finished today', () => {
  const done = item('done-series', {
    due: { date: today },
    occurrence: today,
    completedAt: '2027-01-10T12:00:00Z',
  })

  assert.deepEqual(todayProgress([...items, done], today, 'America/Sao_Paulo'), {
    done: 1,
    total: 4,
  })
})

test('Today shows only the completed rows counted by the ring', () => {
  const finished = { completedAt: '2027-01-10T12:00:00Z', due: { date: today } }
  const entries = [
    ...items,
    item('done', finished),
    item('archived', { ...finished, archivedAt: finished.completedAt }),
    item('prior', { ...finished, due: { date: '2027-01-09' } }),
  ]
  const rows = groupTasks(entries, 'today', today, 'UTC').find((group) => group.key === 'completed')

  assert.deepEqual(
    rows?.items.map((item) => item.id),
    ['done'],
  )
  assert.equal(rows?.items.length, todayProgress(entries, today, 'UTC').done)
})

test('navigation counts pending tasks separately from history', () => {
  assert.deepEqual(filterCounts(items, today, 'America/Sao_Paulo'), {
    all: 6,
    today: 4,
    upcoming: 1,
    undated: 1,
    archived: 0,
    completed: 1,
  })
})
