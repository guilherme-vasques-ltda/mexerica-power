// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { retainRevision } from './retention'

import type { DocumentRow, Revision } from './storage'

function version(sequence: number, minutes: number, author = 'owner'): Revision {
  return {
    version: sequence,
    createdAt: new Date(minutes * 60_000).toISOString(),
    author,
    title: 'Plan',
    fileId: String(sequence),
    folder: '',
    template: false,
  }
}

function document(): DocumentRow {
  return {
    _id: 'id',
    ownerId: 'owner',
    teamId: 'team',
    scope: 'personal',
    sequence: 1,
    head: version(1, 0),
    history: [],
    comments: [],
    grants: [],
    archived: false,
  }
}

test('the coalescing window starts with the first automatic write and never crosses authors', () => {
  const row = document()

  retainRevision(row, version(2, 1), true)
  expect(retainRevision(row, version(3, 15), true)).toEqual(['2'])
  expect(retainRevision(row, version(4, 16), true)).toEqual([])
  expect(retainRevision(row, version(5, 17, 'other'), true)).toEqual([])
  expect(row.history.map((r) => r.version)).toEqual([1, 3, 4])
})

test('only the oldest automatic checkpoint expires after twenty retained autosaves', () => {
  const row = document()

  for (let n = 2; n <= 22; n++) expect(retainRevision(row, version(n, n * 15), true)).toEqual([])
  expect(retainRevision(row, version(23, 23 * 15), true)).toEqual(['2'])
  expect(row.history).toHaveLength(21)
  expect(row.history[0]?.fileId).toBe('1')
  expect(row.history[1]?.fileId).toBe('3')
})

test('the history cap rejects an additional write without evicting manual revisions', () => {
  const row = document()

  row.history = Array.from({ length: 1000 }, (_, i) => version(i + 1, i))
  row.head = version(1001, 1001)
  expect(() => retainRevision(row, version(1002, 1002), false)).toThrow('Version history full')
  expect(row.history[0]?.version).toBe(1)
  expect(row.head.version).toBe(1001)
})
