import assert from 'node:assert/strict'
import { test } from 'node:test'

import { diffRows } from './diff.ts'

test('only what changed and the lines around it, with what cannot be seen drawn', () => {
  const before = Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\n')
  const { rows, added, removed, large } = diffRows(before, before.replace('line 10', 'a \u202E b'))

  assert.deepEqual([added, removed, large], [1, 1, false])
  assert.deepEqual(
    rows.filter((row) => row.kind !== 'same').map((row) => [row.kind, row.text]),
    [
      ['gap', '…'],
      ['del', 'line 10'],
      ['add', 'a ⟨U+202E⟩ b'],
      ['gap', '…'],
    ],
  )
})

test('a long change is marked as large', () => {
  assert.equal(diffRows(null, 'x\n'.repeat(400)).large, true)
})
