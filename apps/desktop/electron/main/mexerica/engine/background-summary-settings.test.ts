import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  claimSummaryPreparation,
  readSummarySettings,
  saveSummarySettings,
} from './background-summary-settings.ts'

test('local consent survives a reopen, but cannot cross tabs, teams, models or connections', (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), 'background-summary-'))

  t.after(() => rmSync(folder, { force: true, recursive: true }))
  const scope = { team: 'demo', chat: 'violet', model: 'model-a', revision: 'connection-a' }
  const limits = { prepareAt: 150_000, applyAt: 300_000 }

  assert.equal(readSummarySettings(folder, scope), null)
  const prefix = 'a'.repeat(64)

  assert.equal(claimSummaryPreparation(folder, scope, prefix), false)
  saveSummarySettings(folder, scope, limits)
  assert.deepEqual(readSummarySettings(folder, { ...scope }), limits)
  assert.equal(claimSummaryPreparation(folder, scope, prefix), true)
  assert.equal(claimSummaryPreparation(folder, { ...scope }, prefix), false)

  for (const change of [
    { team: 'other-team' },
    { chat: 'other-tab' },
    { model: 'model-b' },
    { revision: 'connection-b' },
  ])
    assert.equal(readSummarySettings(folder, { ...scope, ...change }), null)

  saveSummarySettings(folder, scope, null)
  assert.equal(readSummarySettings(folder, { ...scope }), null)
  saveSummarySettings(folder, scope, limits)
  assert.equal(claimSummaryPreparation(folder, scope, prefix), false)
  assert.equal(claimSummaryPreparation(folder, scope, 'b'.repeat(64)), true)
})
