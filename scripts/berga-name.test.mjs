import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

// Berga is written "Berga" wherever people see it, also on the phone, in the Chrome extension
// and in the CLI. Desktop and the server have their own name.test.ts.
const SHOUTED = /(?<![A-Za-z0-9_$])BERGA(?![A-Za-z0-9_$])/
const SOURCES = [
  'apps/android/app/src/main/**/*.{kt,java,xml}',
  'apps/android/mexerica/**/*.{kt,java,xml}',
  'apps/ios/**/*.{swift,xcstrings,plist}',
  'apps/extension/src/**/*.{ts,tsx,js,html,json}',
  'apps/extension/static/**/*.{js,html,json}',
  'apps/cli/src/**/*.rs',
]
const root = fileURLToPath(new URL('../', import.meta.url))

const COMMENT = /<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|(?<!\S)\/\/.*/g

/** The file without its comments, which nobody sees. */
function visible(source) {
  let text = source
  let previous

  do {
    previous = text
    text = text.replaceAll(COMMENT, '')
  } while (text !== previous)

  return text
}

/** What people can read in a source file: in a compiled language, only its text literals. */
const readable = (path, source) =>
  /\.(kt|java|swift|rs)$/.test(path)
    ? (visible(source).match(/"(?:\\.|[^"\\])*"/g) ?? []).join('\n')
    : visible(source)

const files = (pattern) =>
  globSync(pattern, { cwd: root }).filter(
    (path) => !/(^|[\\/])(tests?|build|node_modules)[\\/]|\.test\./.test(path),
  )

test('the check sees shouted text and skips identifiers and comments', () => {
  assert.match(visible('Text("Ask BERGA")'), SHOUTED)
  assert.match(visible('<string name="a">BERGA</string>'), SHOUTED)
  assert.doesNotMatch(visible('const val BERGA_NAME = "Berga" // BERGA'), SHOUTED)
  assert.doesNotMatch(visible('/* BERGA */ <!-- BERGA -->'), SHOUTED)
  assert.match(readable('A.kt', 'BERGA -> "BERGA"'), SHOUTED)
  assert.doesNotMatch(readable('A.kt', 'BERGA -> "Berga"'), SHOUTED)
})

test('no phone, extension or CLI text spells Berga in capitals', () => {
  for (const pattern of SOURCES.filter((p) => !p.includes('android/mexerica/**'))) {
    assert.ok(files(pattern).length > 0, `nothing matched ${pattern}`)
  }
  const shouted = SOURCES.flatMap(files).filter((path) =>
    SHOUTED.test(readable(path, readFileSync(`${root}${path}`, 'utf8'))),
  )

  assert.deepEqual(shouted, [])
})
