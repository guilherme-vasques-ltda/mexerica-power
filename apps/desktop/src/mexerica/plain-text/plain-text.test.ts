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

const AVOIDED =
  /\bruntimes?\b|\bentornos? de ejecución\b|\bambientes? de execução\b|Mexerica Engine/iu
// The word "runtime" as each language wrote it; zh-CN 运行时 also means "while running", so it is left out.
const RUNTIME_WORD: Partial<Record<keyof typeof MESSAGES, RegExp>> = {
  de: /laufzeit/iu,
  fr: /environnements? d[’']exécution/iu,
  it: /tempo di esecuzione/iu,
  ja: /ランタイム/u,
  ko: /런타임/u,
  th: /รันไทม์/u,
  'zh-CN': /运行环境/u,
  'zh-TW': /執行環境|執行階段/u,
}
const shown = (text: string) => text.replace(/\{\w+\}/gu, '')
const placeholders = (text: string) => (text.match(/\{\w+\}/gu) ?? []).sort().join()

test('every plain English rewrite replaces a real key and keeps its placeholders', () => {
  for (const [key, text] of Object.entries(PLAIN)) {
    assert.ok(key in MESSAGES['pt-BR'], key)
    assert.equal(placeholders(text), placeholders(key.replace(/\|\w+$/u, '')), key)
    assert.equal(englishText(key), text)
  }
})

test('people never see the word runtime or the Mexerica Engine name, in any language', () => {
  for (const key of Object.keys(MESSAGES['pt-BR'])) {
    if (ALLOWED.has(key)) continue
    assert.doesNotMatch(shown(englishText(key)), AVOIDED, key)
    for (const [lang, messages] of Object.entries(MESSAGES)) {
      const text = shown(messages[key] ?? '')

      assert.doesNotMatch(text, AVOIDED, `${lang}: ${key}`)
      const word = RUNTIME_WORD[lang as keyof typeof MESSAGES]

      if (word) assert.doesNotMatch(text, word, `${lang}: ${key}`)
    }
  }
})
