// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { findCaseClashes } from './check-path-case.mjs'

test('detects files whose paths differ only in case', () => {
  assert.deepEqual(findCaseClashes(['apps/desktop/Foo.ts', 'apps/desktop/foo.ts']), [
    ['apps/desktop/Foo', 'apps/desktop/foo'],
    ['apps/desktop/Foo.ts', 'apps/desktop/foo.ts'],
  ])
})

test('detects directories whose names differ only in case', () => {
  assert.deepEqual(findCaseClashes(['apps/Desktop/a.ts', 'apps/desktop/b.ts']), [
    ['apps/Desktop', 'apps/desktop'],
  ])
})

test('detects script module stem collisions across different script extensions', () => {
  assert.deepEqual(findCaseClashes(['src/drive/Library.test.tsx', 'src/drive/library.test.ts']), [
    ['src/drive/Library.test', 'src/drive/library.test'],
  ])
})

test('allows non-script assets with the same stem in different case', () => {
  assert.deepEqual(findCaseClashes(['src/WorkTrail.tsx', 'src/workTrail.css']), [])
})

test('detects NFC vs NFD normalized collisions on APFS', () => {
  assert.deepEqual(findCaseClashes(['src/caf\u00e9.ts', 'src/cafe\u0301.ts']), [
    ['src/cafe\u0301', 'src/caf\u00e9'],
    ['src/cafe\u0301.ts', 'src/caf\u00e9.ts'],
  ])
})

test('detects script file colliding with folder index module', () => {
  assert.deepEqual(findCaseClashes(['src/Foo.ts', 'src/foo/index.ts']), [['src/Foo', 'src/foo']])
})

test('returns empty array when all tracked paths are case-distinct', () => {
  assert.deepEqual(
    findCaseClashes([
      'apps/desktop/src/mexerica/drive/DriveLibrary.tsx',
      'apps/desktop/src/mexerica/drive/DriveLibrary.test.tsx',
      'apps/desktop/src/mexerica/drive/library.ts',
      'apps/desktop/src/mexerica/drive/library.test.ts',
    ]),
    [],
  )
})
