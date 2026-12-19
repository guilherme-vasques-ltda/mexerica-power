import assert from 'node:assert/strict'
import test from 'node:test'

import { englishText } from '../../i18n/languages.ts'
import { loadAllLocalesForTest } from '../../i18n/loadAllLocalesForTest.ts'

import plain from './en.json' with { type: 'json' }

const MESSAGES = loadAllLocalesForTest()
const PLAIN: Record<string, string> = plain

// Screens other work owns or that configure a technical service by its own words.
const ALLOWED = new Set([
  'MongoDB runtime parameters',
  'Runtime health',
  'Runtime|cloud',
  'No Bot uses {name} yet. Pick it as a Bot’s runtime.',
  'Only the Engine connection is removed. The original key stays with the previous runtime.',
  "Runs on one of your team's online runtimes when created, refreshed, or on the dashboard's auto-refresh schedule. Available globals: {params}, {nuphos} (read-only Nuphos APIs as the script author, limited to the credentials selected above), and {emit}. Editing the script creates a new version; old snapshots keep theirs.",
])

const AVOIDED = /\bruntimes?\b|\bentornos? de ejecución\b|\bambientes? de execução\b/iu
const shown = (text: string) => text.replace(/\{\w+\}/gu, '')
const placeholders = (text: string) => (text.match(/\{\w+\}/gu) ?? []).sort().join()

test('every plain English rewrite replaces a real key and keeps its placeholders', () => {
  for (const [key, text] of Object.entries(PLAIN)) {
    assert.ok(key in MESSAGES['pt-BR'], key)
    assert.equal(placeholders(text), placeholders(key.replace(/\|\w+$/u, '')), key)
    assert.equal(englishText(key), text)
  }
})

test('people never see the word runtime in English, Portuguese or Spanish', () => {
  for (const key of Object.keys(MESSAGES['pt-BR'])) {
    if (ALLOWED.has(key)) continue
    for (const text of [englishText(key), MESSAGES['pt-BR'][key], MESSAGES.es[key] ?? '']) {
      assert.doesNotMatch(shown(text), AVOIDED, key)
    }
  }
})
