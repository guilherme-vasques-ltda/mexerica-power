import assert from 'node:assert/strict'
import { test } from 'node:test'

import { countSidebarStatuses, formatStatusCount, hasStatusCounts } from './sidebarStatusCounts.ts'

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
