// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { buildSideBySide, parseUnifiedDiff } from './diffModel.ts'

test('numbers lines across multiple hunks and skips the file header', () => {
  const patch = [
    'diff --git a/a.txt b/a.txt',
    '@@ -1,3 +1,4 @@',
    ' one',
    '-two',
    '+TWO',
    '+three',
    ' four',
    '@@ -10,2 +11,1 @@',
    '-ten',
    ' eleven',
  ].join('\n')

  assert.deepEqual(parseUnifiedDiff(patch), [
    { kind: 'hunk', text: '@@ -1,3 +1,4 @@', oldLine: null, newLine: null },
    { kind: 'context', text: 'one', oldLine: 1, newLine: 1 },
    { kind: 'del', text: 'two', oldLine: 2, newLine: null },
    { kind: 'add', text: 'TWO', oldLine: null, newLine: 2 },
    { kind: 'add', text: 'three', oldLine: null, newLine: 3 },
    { kind: 'context', text: 'four', oldLine: 3, newLine: 4 },
    { kind: 'hunk', text: '@@ -10,2 +11,1 @@', oldLine: null, newLine: null },
    { kind: 'del', text: 'ten', oldLine: 10, newLine: null },
    { kind: 'context', text: 'eleven', oldLine: 11, newLine: 11 },
  ])
})

test('keeps the no-newline marker row', () => {
  const rows = parseUnifiedDiff('@@ -1 +1 @@\n-old\n\\ No newline at end of file\n+new')

  assert.deepEqual(rows.at(-2), {
    kind: 'noNewline',
    text: '\\ No newline at end of file',
    oldLine: null,
    newLine: null,
  })
})

test('handles pure additions and pure deletions', () => {
  const addition = parseUnifiedDiff('@@ -0,0 +1,2 @@\n+first\n+second')
  const deletion = parseUnifiedDiff('@@ -1,2 +0,0 @@\n-first\n-second')

  assert.deepEqual(addition, [
    { kind: 'hunk', text: '@@ -0,0 +1,2 @@', oldLine: null, newLine: null },
    { kind: 'add', text: 'first', oldLine: null, newLine: 1 },
    { kind: 'add', text: 'second', oldLine: null, newLine: 2 },
  ])
  assert.deepEqual(deletion, [
    { kind: 'hunk', text: '@@ -1,2 +0,0 @@', oldLine: null, newLine: null },
    { kind: 'del', text: 'first', oldLine: 1, newLine: null },
    { kind: 'del', text: 'second', oldLine: 2, newLine: null },
  ])
})

test('pairs deletions with following additions in the same block', () => {
  const rows = parseUnifiedDiff(
    '@@ -1,4 +1,3 @@\n same\n-old one\n-old two\n+new one\n ctx\n-old three\n+new two',
  )
  const paired = buildSideBySide(rows)

  assert.deepEqual(
    paired.map((entry) => {
      if (entry.kind !== 'lines') return entry.kind

      return [entry.left?.text ?? null, entry.right?.text ?? null]
    }),
    [
      'hunk',
      ['same', 'same'],
      ['old one', 'new one'],
      ['old two', null],
      ['ctx', 'ctx'],
      ['old three', 'new two'],
    ],
  )
})
