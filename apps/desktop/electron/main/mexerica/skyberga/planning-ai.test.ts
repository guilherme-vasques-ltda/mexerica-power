// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { preferences } from './preferences.ts'

test('stores the AI choice separately so older apps can still read Skyberga settings', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sky-planning-'))

  try {
    const prefs = preferences(dir)

    assert.equal(prefs.planningPreference('owner'), 'fast')
    prefs.update('owner', { planningPreference: 'agent' })
    assert.equal(preferences(dir).planningPreference('owner'), 'agent')
    assert.equal(prefs.planningPreference('another-account'), 'fast')
    const choices = readdirSync(dir)
    const settings = choices.find((name) => name.endsWith('.json'))
    const choice = choices.find((name) => name.endsWith('.planning'))

    assert.ok(settings && choice)
    assert.equal(
      Object.hasOwn(JSON.parse(readFileSync(join(dir, settings), 'utf8')), 'planningPreference'),
      false,
    )
    writeFileSync(join(dir, choice), 'invalid')
    assert.equal(preferences(dir).planningPreference('owner'), 'agent')
    assert.throws(() => prefs.update('owner', { planningPreference: 'other' as 'fast' }))
  } finally {
    rmSync(dir, { force: true, recursive: true })
  }
})
