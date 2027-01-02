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

test('what hides code is drawn, and a very long line makes the change large', () => {
  const { rows, large } = diffRows(
    null,
    '// note\rrun()\n// note\u2028run()\n\u3164 = 1\nok 👍\uFE0F\n',
  )

  assert.deepEqual(
    rows.map((row) => row.text),
    ['// note⟨U+000D⟩run()', '// note⟨U+2028⟩run()', '⟨U+3164⟩ = 1', 'ok 👍\uFE0F'],
  )
  assert.equal(large, false)
  assert.equal(diffRows('a\n', `a = 1;${' '.repeat(600)}run()\n`).large, true)
})
