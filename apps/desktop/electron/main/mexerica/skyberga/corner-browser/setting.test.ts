import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { preferences } from '../preferences.ts'
import { isSettingsPatch } from '../settings-wire.ts'

test('the corner browser is on by default, and disabling it persists for only that account', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'corner-setting-'))

  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const prefs = preferences(dir)

  assert.equal(prefs.cornerBrowser('one'), true)
  assert.equal(prefs.cornerBrowser('one', false), false)
  assert.equal(prefs.windowWatch('one'), true)
  assert.equal(prefs.cornerBrowser('two'), true)
  assert.equal(preferences(dir).cornerBrowser('one'), false)
  assert.equal(prefs.cornerBrowser('one', true), true)
  assert.equal(preferences(dir).cornerBrowser('one'), true)
})

test('the settings bridge accepts a boolean corner browser choice only', () => {
  assert.equal(isSettingsPatch({ cornerBrowser: false }), true)
  assert.equal(isSettingsPatch({ cornerBrowser: 'off' }), false)
})
