// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { preferences } from './preferences.ts'

test('the chosen mode is still there after the app closes, and Act is on for who never chose', () => {
  const dir = mkdtempSync(join(tmpdir(), 'skyberga-mode-'))

  try {
    assert.equal(preferences(dir).mode('ana'), 'act')
    for (const mode of ['background', 'show', 'act'] as const) {
      preferences(dir).rememberMode('ana', mode)
      assert.equal(preferences(dir).mode('ana'), mode)
    }
    preferences(dir).rememberMode('ana', 'background')
    assert.equal(preferences(dir).mode('bia'), 'act', 'the choice of one person is not of another')
  } finally {
    rmSync(dir, { recursive: true })
  }
})
