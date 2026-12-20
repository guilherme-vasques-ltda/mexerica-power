import assert from 'node:assert/strict'
import { test } from 'node:test'

import { compare } from './diff.ts'

import type { IndexEntry } from './types.ts'

const file = (hash: string | undefined, extra: Partial<IndexEntry> = {}): IndexEntry => ({
  kind: 'file',
  size: 1,
  mtimeMs: 1,
  ctimeMs: 1,
  dev: 1,
  ino: 1,
  mode: 0o644,
  nlink: 1,
  ...(hash ? { hash } : {}),
  ...extra,
})

test('created, modified and deleted files, compared by content', () => {
  const changes = compare(
    {
      'same.txt': file('a'),
      'edit.txt': file('b'),
      'gone.txt': file('c'),
      'touched.txt': file('d'),
    },
    {
      'same.txt': file('a'),
      'edit.txt': file('B', { mtimeMs: 2 }),
      'new.txt': file('e'),
      'touched.txt': file('d', { mtimeMs: 9 }),
    },
  )

  assert.deepEqual(
    changes.map(({ rel, change, before, after, skip }) => [rel, change, before, after, skip]),
    [
      ['edit.txt', 'modified', 'b', 'B', null],
      ['gone.txt', 'deleted', 'c', null, null],
      ['new.txt', 'created', null, 'e', null],
    ],
  )
})

test('a file with no copy before the round is skipped as no_copy', () => {
  const [changed] = compare({ 'a.txt': file(undefined) }, { 'a.txt': file('x', { mtimeMs: 5 }) })

  assert.equal(changed?.skip, 'no_copy')
  assert.deepEqual(compare({ 'a.txt': file(undefined) }, { 'a.txt': file('x') }), [])
})

test('the skip of a file too big to keep travels with it', () => {
  const [changed] = compare(
    { 'big.bin': file(undefined, { skip: 'too_big' }) },
    { 'big.bin': file(undefined, { skip: 'too_big', size: 9 }) },
  )

  assert.equal(changed?.skip, 'too_big')
})

test('a link or special file that changed is never restorable', () => {
  const link: IndexEntry = { ...file(undefined), kind: 'link' }
  const [changed] = compare({ x: file('a') }, { x: link })

  assert.equal(changed?.skip, 'link_or_special')
  assert.deepEqual(compare({ x: link }, { x: link }), [])
  assert.deepEqual(compare({ d: { ...file(undefined), kind: 'dir' } }, {}), [])
})
