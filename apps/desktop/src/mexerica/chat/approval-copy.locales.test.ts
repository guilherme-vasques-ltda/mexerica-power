import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

const LOCALES = join(import.meta.dirname, '..', '..', 'i18n', 'locales')
const SENTENCE = 'Needs your OK: “{action}”. Nothing runs before that.'
const ACTIONS = [
  'Open a web page',
  'See the open tabs',
  'Read a web page|action',
  'Click on the page',
  'Type text|action',
  'Press a key',
  'Scroll the page',
  'Show a tab',
  'Close a tab',
  'Control the screen',
]
const files = readdirSync(LOCALES).filter((file) => file.endsWith('.json'))

test('every language quotes the action, so its grammar never depends on the title', () => {
  assert.equal(files.length, 20)
  for (const file of files) {
    const messages: Record<string, string> = JSON.parse(readFileSync(join(LOCALES, file), 'utf8'))

    assert.match(messages[SENTENCE] ?? '', /[“„«「]\s?\{action\}\s?[”“»」]/u, file)
    for (const action of ACTIONS) {
      assert.ok(messages[action], `${file}: ${action}`)
      assert.doesNotMatch(messages[action], /_|chrome|mac/iu, `${file}: ${action}`)
    }
  }
})
