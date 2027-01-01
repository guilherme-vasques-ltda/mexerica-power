import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { createPointHint, HINT_TIMES } from './point-hint.ts'

test('the hint comes in the language of the app until the gesture worked a few times', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'point-hint-'))
  const hint = (locale: 'en' | 'pt-BR' = 'pt-BR') =>
    createPointHint(join(dir, 'hint'), () => locale)

  t.after(() => rmSync(dir, { recursive: true }))
  assert.equal(hint('en').text(), 'Click or drag · Esc leaves')
  for (let times = 0; times < HINT_TIMES; times++) {
    assert.equal(hint().text(), 'Clique ou arraste · Esc sai')
    hint().learned()
  }
  assert.equal(hint().text(), null)
  hint().learned()
  assert.equal(hint().text(), null)
})
