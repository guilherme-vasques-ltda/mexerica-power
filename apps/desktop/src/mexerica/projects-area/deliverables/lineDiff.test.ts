import assert from 'node:assert/strict'
import { test } from 'node:test'

import { lineDiff } from './lineDiff.ts'

test('a line comparison keeps what stayed and marks what went and what came', () => {
  assert.deepEqual(lineDiff('a\nb\nc', 'a\nx\nc'), ['  a', '- b', '+ x', '  c'])
  assert.deepEqual(lineDiff('a', 'a\nb'), ['  a', '+ b'])
  assert.deepEqual(lineDiff('a\nb', 'b'), ['- a', '  b'])
  assert.deepEqual(lineDiff('same', 'same'), ['  same'])
})

test('past the budget it still shows every line, removed then added', () => {
  const before = Array.from({ length: 3000 }, (_, n) => `a${String(n)}`).join('\n')
  const after = Array.from({ length: 3000 }, (_, n) => `b${String(n)}`).join('\n')
  const lines = lineDiff(before, after)

  assert.equal(lines.length, 6000)
  assert.equal(lines[0], '- a0')
  assert.equal(lines[3000], '+ b0')
})
