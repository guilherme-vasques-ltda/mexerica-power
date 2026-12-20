import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  countSidebarStatuses,
  formatStatusCount,
  groupStatusCountsByRow,
  hasStatusCounts,
} from './sidebarStatusCounts.ts'

test('a count of zero is not written and 10 or more reads as 9+', () => {
  assert.equal(formatStatusCount(0), '')
  assert.equal(formatStatusCount(-1), '')
  assert.equal(formatStatusCount(1), '1')
  assert.equal(formatStatusCount(9), '9')
  assert.equal(formatStatusCount(10), '9+')
  assert.equal(formatStatusCount(42), '9+')
})

test('an empty list has nothing waiting and nothing failed', () => {
  assert.deepEqual(countSidebarStatuses([]), { waiting: 0, failed: 0 })
  assert.equal(hasStatusCounts(countSidebarStatuses([])), false)
})

test('waiting and failed rows count apart, ignoring unread and idle rows', () => {
  const counts = countSidebarStatuses([
    { dot: 'waiting' },
    { dot: 'unread' },
    { dot: null },
    { dot: 'waiting', failed: true },
    { failed: true },
    {},
  ])

  assert.deepEqual(counts, { waiting: 2, failed: 2 })
  assert.equal(hasStatusCounts(counts), true)
  assert.deepEqual(countSidebarStatuses([{ dot: 'waiting' }]), { waiting: 1, failed: 0 })
  assert.deepEqual(countSidebarStatuses([{ failed: true }]), { waiting: 0, failed: 1 })
})

test('a group sums the counts of every bot and sub-task it holds', () => {
  const group = [
    { dot: 'waiting' },
    { failed: true },
    { dot: 'waiting' },
    { failed: true },
    { failed: true },
  ]

  assert.deepEqual(countSidebarStatuses(group), { waiting: 2, failed: 3 })
  assert.equal(formatStatusCount(countSidebarStatuses(group).waiting), '2')
  assert.equal(formatStatusCount(countSidebarStatuses(group).failed), '3')
})

test('a Bot row counts its own conversation and every sub-task under it', () => {
  const rows = [
    { key: 'agent-session:bot', failed: true },
    { key: 'agent-session:a', parentKey: 'agent-session:bot', dot: 'waiting' as const },
    { key: 'agent-session:b', parentKey: 'agent-session:bot', dot: 'waiting' as const },
    { key: 'agent-session:a1', parentKey: 'agent-session:a', failed: true },
  ]
  const counts = groupStatusCountsByRow(rows)

  assert.deepEqual(counts.get('agent-session:bot'), { waiting: 2, failed: 2 })
  assert.deepEqual(counts.get('agent-session:a'), { waiting: 1, failed: 1 })
  assert.deepEqual(counts.get('agent-session:b'), { waiting: 1, failed: 0 })
  assert.deepEqual(counts.get('agent-session:a1'), { waiting: 0, failed: 1 })
})

test('a Bot with twelve waiting sub-tasks formats its count as 9+', () => {
  const rows = [
    { key: 'agent-session:bot' },
    ...Array.from({ length: 12 }, (_, i) => ({
      key: `agent-session:k${String(i)}`,
      parentKey: 'agent-session:bot',
      dot: 'waiting' as const,
    })),
  ]
  const counts = groupStatusCountsByRow(rows).get('agent-session:bot')

  assert.equal(formatStatusCount(counts?.waiting ?? 0), '9+')
  assert.equal(counts?.waiting, 12)
})
