// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { importFileCheck } from './file-check.ts'

const files = ['one', 'two', 'empty', 'four'].map((path) => ({ path }))

test('counts unique receipts for these selected files, including a verified empty file', () => {
  assert.deepEqual(
    importFileCheck([...files, files[0]!], ['one', 'two', 'empty', 'one', 'other']),
    {
      checked: 3,
      total: 4,
    },
  )
  assert.deepEqual(importFileCheck(files, ['other']), { checked: 0, total: 4 })
})

test('distinguishes no receipts yet, an older response, and no files selected', () => {
  assert.deepEqual(importFileCheck(files, []), { checked: 0, total: 4 })
  assert.deepEqual(importFileCheck(files), { total: 4 })
  assert.equal(importFileCheck([], ['other']), undefined)
})
